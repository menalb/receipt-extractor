using System;
using System.Linq;
using ReceiptLoader.Analyzer;
using Xunit;

namespace ReceiptLoader.Tests
{
    public class TextAnalyzerTest
    {
        private static TextractBlocks ReceiptHeader() =>
            new TextractBlocks()
                .Line("SUPERMERCATO ESEMPIO")
                .Line("ESEMPIO S.R.L.")
                .Line("VIA DEI TEST 1")
                .Line("00100 ROMA")
                .Line("TEL 0612345678")
                .Line("P.IVA 01234567890")
                .Line("05-12-2026 18:30")
                .Line("DOCUMENTO N. 0042-0007");

        [Fact]
        public void Extracts_The_Shop_From_The_Header_Lines()
        {
            var result = new TextAnalyzer().AnalyzeDocument(ReceiptHeader().Build());

            Assert.Equal("SUPERMERCATO ESEMPIO", result.Shop.Name);
            Assert.Equal("ESEMPIO S.R.L.", result.Shop.Owner);
            Assert.Equal("VIA DEI TEST 1", result.Shop.Address);
            Assert.Equal("00100 ROMA", result.Shop.City);
            Assert.Equal("0612345678", result.Shop.PhoneNumber);
            Assert.Equal("01234567890", result.Shop.VAT);
        }

        [Theory]
        [InlineData("05-12-2026 18:30")]
        [InlineData("05/12/26 18:30")]
        public void Extracts_The_Date_From_The_Line_Before_The_Document_Number(string dateLine)
        {
            var blocks = new TextractBlocks()
                .Line("SHOP")
                .Line(dateLine)
                .Line("DOCUMENTO N. 0042-0007")
                .Build();

            var result = new TextAnalyzer().AnalyzeDocument(blocks);

            Assert.Equal(new DateTime(2026, 12, 5, 18, 30, 0), result.DateTime);
        }

        [Fact]
        public void The_Date_Is_Null_When_It_Cannot_Be_Parsed()
        {
            var blocks = new TextractBlocks().Line("SHOP").Line("no date here").Line("DOC. 1").Build();

            Assert.Null(new TextAnalyzer().AnalyzeDocument(blocks).DateTime);
        }

        [Fact]
        public void Extracts_Items_And_Totals_From_A_Table_With_A_Header_Row()
        {
            var blocks = ReceiptHeader()
                .Table(
                    new[] { "DESCRIZIONE", "IVA", "PREZZO" },
                    new[] { "PANE INTEGRALE", "4%", "2,50" },
                    new[] { "LATTE", "10%", "1,29" },
                    new[] { "TOTALE COMPLESSIVO", "", "3,79" },
                    new[] { "DI CUI IVA", "", "0,21" })
                .Build();

            var result = new TextAnalyzer().AnalyzeDocument(blocks);

            var items = result.Items.Items.ToList();
            Assert.Equal(2, items.Count);
            Assert.Equal(("PANE INTEGRALE", 4m, 2.50m), (items[0].Name, items[0].VAT, items[0].Price));
            Assert.Equal(("LATTE", 10m, 1.29m), (items[1].Name, items[1].VAT, items[1].Price));
            Assert.Equal(3.79m, result.Items.Total);
            Assert.Equal(0.21m, result.Items.TotalVAT);
        }

        [Fact]
        public void Falls_Back_To_The_Lines_For_Totals_When_There_Is_No_Table()
        {
            var blocks = ReceiptHeader()
                .Line("TOTALE EURO")
                .Line("12,50")
                .Line("DI CUI IVA")
                .Line("1,14")
                .Build();

            var result = new TextAnalyzer().AnalyzeDocument(blocks);

            Assert.Empty(result.Items.Items);
            Assert.Equal(12.50m, result.Items.Total);
            Assert.Equal(1.14m, result.Items.TotalVAT);
        }

        [Theory]
        [InlineData("it-IT")]
        [InlineData("en-US")]
        public void Prices_Parse_The_Same_Whatever_The_Process_Culture(string culture)
        {
            var original = System.Globalization.CultureInfo.CurrentCulture;
            System.Globalization.CultureInfo.CurrentCulture = new System.Globalization.CultureInfo(culture);
            try
            {
                var blocks = ReceiptHeader().Line("TOTALE EURO").Line("12,50").Build();

                Assert.Equal(12.50m, new TextAnalyzer().AnalyzeDocument(blocks).Items.Total);
            }
            finally
            {
                System.Globalization.CultureInfo.CurrentCulture = original;
            }
        }

        [Fact]
        public void An_Unreadable_Price_Is_Null_Not_An_Exception()
        {
            var blocks = ReceiptHeader()
                .Table(
                    new[] { "DESCRIZIONE", "IVA", "PREZZO" },
                    new[] { "SMUDGED", "4%", "??" })
                .Build();

            var item = new TextAnalyzer().AnalyzeDocument(blocks).Items.Items.Single();

            Assert.Equal("SMUDGED", item.Name);
            Assert.Null(item.Price);
        }
    }
}
