using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using Amazon.Textract.Model;
using ReceiptLoader.Analyzer.Model;

namespace ReceiptLoader.Analyzer
{
    public class BlockAnalisysResult
    {
        public ShopInfo Shop { get; set; }
        public ItemsList Items { get; set; }
        public DateTime? DateTime { get; set; }
    }
    public class TextAnalyzer
    {

        public BlockAnalisysResult AnalyzeDocument(IEnumerable<Block> blocks)
        {
            var ar = new GetDocumentAnalysisResponse
            {
                Blocks = blocks.ToList()
            };

            var document = new TextractDocument(ar);

            var datetime = Extractors.DateTimeExtractor.Extract(document.Pages.FirstOrDefault().Lines);

            var shopInfo = ParseShopInfo(document);
            var items = ParseItems(document);

            return new BlockAnalisysResult
            {
                Shop = shopInfo,
                Items = items,
                DateTime = datetime
            };
        }

        private static ShopInfo ParseShopInfo(TextractDocument document)
        {
            var firstPage = document.Pages.FirstOrDefault();

            var lines = firstPage.Lines.Take(6).ToList();

            var (id, address) = TryParseAddress(lines);
            var phoneNumber = ParseStringLines(lines, new string[] { "TEL" });
            var vat = ParseStringLines(lines, new string[] { "C.F.", "IVA" });

            return new ShopInfo
            {
                Name = lines.Any() ? lines[0]?.Text : string.Empty,
                Owner = lines.Any() && lines.Count>0 ? lines[1]?.Text : string.Empty,
                Address = address,
                City = ParseCity(lines, new List<string> { id, phoneNumber.id, vat.id }),
                PhoneNumber = phoneNumber.text,
                VAT = vat.text
            };
        }

        private static string ParseCity(IEnumerable<Line> lines, IEnumerable<string> idsToExclude)
        {
            var resultLine = lines.Skip(2).Where(line => !idsToExclude.Contains(line.Id));
            return resultLine.Any() ? resultLine.FirstOrDefault().Text : string.Empty;
        }
        private static (string id, string address) TryParseAddress(IEnumerable<Line> lines)
        {
            Func<Line, string> extractResult = line => line.Text;
            var partial = ProcessReuslt(GetLine(lines, "VIA"), extractResult);
            if (partial.id != string.Empty)
                return partial;
            return ProcessReuslt(lines.Skip(1).FirstOrDefault(), extractResult);
        }

        private static (string id, string text) ProcessReuslt(Line line, Func<Line, string> extract)
        {
            if (line != null)
            {
                return (line.Id, extract(line));
            }
            return (string.Empty, string.Empty);
        }
        private static (string id, string text) ParseStringLines(IEnumerable<Line> lines, params string[] contains)
        {
            var resultLine = GetLine(lines, contains);
            return ProcessReuslt(resultLine, line => line.Words.Last().Text);
        }

        private static Line GetLine(IEnumerable<Line> lines, params string[] contains)
        {
            return lines
                    .FirstOrDefault(line => contains
                                .Any(c => line.Text.ToUpper().Contains(c.ToUpper())));
        }


        private static int FindItemDescriptionColumnIndex(Row firstRow)
        {
            var descrCell = firstRow
                                .Cells
                                .FirstOrDefault(cell => cell.Text.ToUpper().Contains("DESCR"));
            if (descrCell != null)
            {
                return descrCell.ColumnIndex - 1;
            }

            return firstRow.Cells.Count > 3 ? 1 : 0;
        }

        private static int FindVatColumnIndex(Row firstRow)
        {
            var vatCell =
            firstRow.Cells.FirstOrDefault(cell => cell.Text.ToUpper().Contains("IVA"));
            if (vatCell != null)
            {
                return vatCell.ColumnIndex - 1;
            }
            var percentCell = firstRow.Cells.FirstOrDefault(cell => cell.Text.Contains("%"));
            if (percentCell != null)
            {
                return percentCell.ColumnIndex - 1;
            }
            return 1;
        }

        private static ItemsList ParseItems(TextractDocument document)
        {
            var items = new List<Item>();
            decimal? tot = null;
            decimal? totVat = null;
            document.Pages.ForEach(page =>
            {
                page.Tables.ForEach(table =>
                {
                    var firstRow = table.Rows[0];
                    var descrIndex = FindItemDescriptionColumnIndex(firstRow);
                    var vatIndex = FindVatColumnIndex(firstRow);
                    var startIndex = firstRow.Cells.Any(cell => cell.Text.ToUpper().Contains("DESCR")) ? 1 : 0;

                    for (var index = startIndex; index < table.Rows.Count; index++)
                    {
                        var row = table.Rows[index];
                        var colsCount = row.Cells.Count;

                        if ((row.Cells[0].Text.Contains("TOT.") || row.Cells[0].Text.Contains("TOTALE")))
                        {
                            (tot, totVat) = GetTotals(table.Rows.Skip(index));
                            break;
                        }
                        else
                        {
                            if (!string.IsNullOrEmpty(row.Cells[0].Text))
                                items.Add(new Item
                                {
                                    Name = row.Cells[descrIndex].Text.Trim(),
                                    VAT = vatIndex < (colsCount - 1) ? ParseVat(row.Cells[vatIndex].Text) : null,
                                    Price = ParsePrice(row.Cells[colsCount - 1].Text),
                                });
                        }
                    }
                });
            });
            //items.ToList().ForEach(i => Console.WriteLine($"{i.Name} - {i.Price}"));
            var sum = items.Sum(i => i.Price);
            return new ItemsList
            {
                Items = items,
                Total = tot ?? ParseDecimalLines(document.Pages[0].Lines, "TOT"),
                TotalVAT = totVat ?? ParseDecimalLines(document.Pages[0].Lines, "DI CUI IVA"),
            };
        }

        private static decimal? ParseDecimalLines(IEnumerable<Line> lines, string contains)
        {
            if (lines == null) return null;
            var decLine = lines.SkipWhile(line => !line.Text.ToUpper().Contains(contains.ToUpper())).Skip(1);
            return decLine != null && decLine.Any() ? ParsePrice(decLine.FirstOrDefault().Text) : null;
        }
        private static (decimal? tot, decimal? totVat) GetTotals(IEnumerable<Row> rows)
        {
            decimal? tot = null;
            decimal? totVat = null;
            var colsCount = rows.FirstOrDefault().Cells.Count;
            foreach (var row in rows)
            {
                var text = row.Cells[0].Text;
                if ((text.Contains("TOT.") || text.Contains("TOTALE")) && !text.Contains("IVA"))
                {
                    tot = ParsePrice(row.Cells[colsCount - 1].Text);
                }
                if (row.Cells[0].Text.Contains("IVA"))
                {
                    totVat = ParsePrice(row.Cells[colsCount - 1].Text);
                }
            }
            return (tot, totVat);
        }

        private static decimal? ParseVat(string value)
        {
            var vat = value.Split(" ").FirstOrDefault(x => x.Contains("%"));
            if (vat != null)
            {
                return ParsePrice(vat);
            }
            return ParsePrice(value);
        }
        private static decimal? ParsePrice(string value)
        {
            decimal result;

            // CleanupNumericValue normalises to '.' as the decimal separator, so parse invariantly:
            // under a comma-decimal culture (e.g. it-IT) "2.50" would otherwise read as 250.
            if (decimal.TryParse(CleanupNumericValue(value), System.Globalization.NumberStyles.Number,
                    System.Globalization.CultureInfo.InvariantCulture, out result))
            {
                return result;
            }
            return null;
        }

        private static string CleanupNumericValue(string value)
        {
            return Regex.Replace(value.Replace(",", "."), "[^0-9.]", "");
        }
    }

    public class ItemsList
    {
        public IEnumerable<Item> Items { get; set; }
        public decimal? Total { get; set; }
        public decimal? TotalVAT { get; set; }
    }
    public class Item
    {
        public string Name { get; set; }
        public decimal? VAT { get; set; }
        public decimal? Price { get; set; }
    }
}