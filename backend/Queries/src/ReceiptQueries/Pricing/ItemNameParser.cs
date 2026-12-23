using System;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace ReceiptQueries.Pricing;

/// <summary>
/// A receipt line reduced to what the price tracker compares: the normalised name ("key"), how
/// many units the line was for, and the price of one unit. Ambiguous lines (the unit price can't
/// be worked out reliably) are still returned, so the UI can list them as excluded.
/// </summary>
public record ParsedItem(string Key, int Quantity, decimal UnitPrice, bool Ambiguous);

/// <summary>
/// Turns the free text Textract (or the user) wrote for a receipt line into a comparable key plus
/// quantity and unit price. Italian receipts write the same product in many ways: "1 X CAFFE'",
/// "2 CAFFE", "CAFFÈ 10%", "CAFFE 1.40" (a unit price inside the name, at a line price of 5.60),
/// "3 X E 1.20". Spellings are not merged here: "CAFFE ORZO" and "CAFFE" stay separate keys and
/// the user picks the ones that are the same product.
/// </summary>
public static class ItemNameParser
{
    // Digits are spelled [0-9], never \d: in .NET \d matches any Unicode digit (OCR does produce
    // e.g. Arabic-Indic ones), which int/decimal.Parse with the invariant culture then rejects.
    private static readonly Regex Whitespace = new(@"\s+", RegexOptions.Compiled);
    // "10%", "10,00%", "22.00 %" at the end of the name.
    private static readonly Regex VatTail = new(@"\s+[0-9]{1,2}([.,][0-9]{1,2})?\s*%$", RegexOptions.Compiled);
    // "3 X E 1.20" / "2X1,40": quantity times unit price, written anywhere in the name ("E" is a misread €).
    private static readonly Regex QuantityTimesUnitPrice = new(@"\b([0-9]{1,3})\s*X\s*E?\s*([0-9]+[.,][0-9]{2})\b", RegexOptions.Compiled);
    // "1 X CAFFE", "2 CAFFE": a quantity before the name.
    private static readonly Regex LeadingQuantity = new(@"^([0-9]{1,2})\s*X?\s+(?=[A-Z])", RegexOptions.Compiled);
    // "CAFFE 1.40": a unit price at the end of the name.
    private static readonly Regex TrailingUnitPrice = new(@"\s([0-9]+[.,][0-9]{2})$", RegexOptions.Compiled);

    private const decimal Tolerance = 0.01m;

    /// <summary>Upper-case, no accents, no apostrophes or asterisks, single spaces.</summary>
    public static string Normalise(string text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return string.Empty;
        }

        var decomposed = text.ToUpperInvariant().Normalize(NormalizationForm.FormD);
        var builder = new StringBuilder(decomposed.Length);
        foreach (var c in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark || c is '\'' or '’' or '*')
            {
                continue;
            }
            builder.Append(c);
        }

        return Whitespace.Replace(builder.ToString().Normalize(NormalizationForm.FormC), " ").Trim();
    }

    public static ParsedItem Parse(string rawName, decimal linePrice)
    {
        var name = VatTail.Replace(Normalise(rawName), string.Empty);
        var quantity = 1;
        decimal? unitPrice = null;
        var ambiguous = false;

        var timesMatch = QuantityTimesUnitPrice.Match(name);
        if (timesMatch.Success)
        {
            quantity = int.Parse(timesMatch.Groups[1].Value, CultureInfo.InvariantCulture);
            unitPrice = ParsePrice(timesMatch.Groups[2].Value);
            name = name.Remove(timesMatch.Index, timesMatch.Length);
            ambiguous = Math.Abs(linePrice - quantity * unitPrice.Value) > Tolerance;
        }
        else
        {
            var leading = LeadingQuantity.Match(name);
            if (leading.Success)
            {
                quantity = int.Parse(leading.Groups[1].Value, CultureInfo.InvariantCulture);
                name = name[leading.Length..];
            }

            var trailing = TrailingUnitPrice.Match(name);
            if (trailing.Success)
            {
                var priceInName = ParsePrice(trailing.Groups[1].Value);
                name = name[..trailing.Index];
                unitPrice = priceInName;

                // The line price must be a whole number of units at the price in the name;
                // anything else (several products on one line, an OCR misread) can't be trusted.
                var units = priceInName > 0 ? Math.Round(linePrice / priceInName) : 0;
                if (units >= 1 && Math.Abs(linePrice - units * priceInName) <= Tolerance)
                {
                    quantity = (int)units;
                }
                else
                {
                    ambiguous = true;
                }
            }
        }

        if (quantity < 1)
        {
            quantity = 1;
            ambiguous = true;
        }

        if (linePrice <= 0)
        {
            ambiguous = true;
        }

        var unit = unitPrice ?? Math.Round(linePrice / quantity, 2);
        var key = Whitespace.Replace(name, " ").Trim();

        return new ParsedItem(key, quantity, unit, ambiguous);
    }

    private static decimal ParsePrice(string text) =>
        decimal.Parse(text.Replace(',', '.'), NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture);
}
