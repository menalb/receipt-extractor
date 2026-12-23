using Xunit;

using ReceiptQueries.Pricing;

namespace ReceiptQueries.Tests;

// Synthetic names only: patterns seen on Italian bar/supermarket receipts, no real receipt data.
public class ItemNameParserTests
{
    [Theory]
    [InlineData("Caffè", "CAFFE")]
    [InlineData("CAFFE'", "CAFFE")]
    [InlineData("caffe’", "CAFFE")]
    [InlineData("*CAFFE*", "CAFFE")]
    [InlineData("  CAFFÉ   MACCHIATO ", "CAFFE MACCHIATO")]
    [InlineData("perché", "PERCHE")]
    [InlineData(null, "")]
    [InlineData("   ", "")]
    public void Normalise_UpperCasesAndDropsAccentsApostrophesAndExtraSpaces(string input, string expected)
    {
        Assert.Equal(expected, ItemNameParser.Normalise(input));
    }

    [Theory]
    [InlineData("CAFFE 10%")]
    [InlineData("CAFFE 10,00%")]
    [InlineData("CAFFE 22.00%")]
    [InlineData("CAFFE 4 %")]
    public void Parse_StripsTheVatTail(string name)
    {
        var parsed = ItemNameParser.Parse(name, 1.20m);

        Assert.Equal(new ParsedItem("CAFFE", 1, 1.20m, false), parsed);
    }

    [Theory]
    [InlineData("1 X CAFFE", 1.30, 1, 1.30)]
    [InlineData("2 X CAFFE'", 2.60, 2, 1.30)]
    [InlineData("2X CAFFE", 2.60, 2, 1.30)]
    [InlineData("2 CAFFE'", 2.80, 2, 1.40)]
    [InlineData("3 CAFFE", 4.00, 3, 1.33)]
    public void Parse_ReadsALeadingQuantity(string name, decimal linePrice, int quantity, decimal unitPrice)
    {
        var parsed = ItemNameParser.Parse(name, linePrice);

        Assert.Equal(new ParsedItem("CAFFE", quantity, unitPrice, false), parsed);
    }

    [Fact]
    public void Parse_KeepsADifferentSpellingAsItsOwnKey()
    {
        Assert.Equal("CAFE", ItemNameParser.Parse("4 CAFE", 4.80m).Key);
    }

    [Theory]
    [InlineData("CAFFE 1.40", 5.60, 4)]
    [InlineData("CAFFE 1,40", 1.40, 1)]
    [InlineData("2 CAFFE 1.40", 2.80, 2)]
    public void Parse_UsesAUnitPriceWrittenInTheName(string name, decimal linePrice, int quantity)
    {
        var parsed = ItemNameParser.Parse(name, linePrice);

        Assert.Equal(new ParsedItem("CAFFE", quantity, 1.40m, false), parsed);
    }

    [Fact]
    public void Parse_MarksAUnitPriceThatDoesNotDivideTheLinePriceAsAmbiguous()
    {
        var parsed = ItemNameParser.Parse("CAFFE 1.40", 5.00m);

        Assert.Equal(new ParsedItem("CAFFE", 1, 1.40m, true), parsed);
    }

    [Fact]
    public void Parse_ReadsQuantityTimesUnitPrice()
    {
        var parsed = ItemNameParser.Parse("CAFFE 3 X E 1.20", 3.60m);

        Assert.Equal(new ParsedItem("CAFFE", 3, 1.20m, false), parsed);
    }

    [Fact]
    public void Parse_LeavesAnEmptyKeyWhenTheNameIsOnlyQuantityTimesPrice()
    {
        var parsed = ItemNameParser.Parse("3 X E 1.20", 3.60m);

        Assert.Equal(new ParsedItem("", 3, 1.20m, false), parsed);
    }

    [Fact]
    public void Parse_MarksQuantityTimesUnitPriceThatDisagreesWithTheLinePriceAsAmbiguous()
    {
        Assert.True(ItemNameParser.Parse("CAFFE 3 X 1.20", 2.40m).Ambiguous);
    }

    [Theory]
    [InlineData("CAFFE ORZO", "CAFFE ORZO")]
    [InlineData("CAFFE DECA", "CAFFE DECA")]
    [InlineData("CAFFE MAC.", "CAFFE MAC.")]
    [InlineData("CAFFE AMERICANO", "CAFFE AMERICANO")]
    [InlineData("CAFFETTERIA", "CAFFETTERIA")]
    public void Parse_KeepsVariantsAsSeparateKeys(string name, string key)
    {
        Assert.Equal(key, ItemNameParser.Parse(name, 1.50m).Key);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-1.20)]
    public void Parse_MarksAZeroOrNegativeLinePriceAsAmbiguous(decimal linePrice)
    {
        Assert.True(ItemNameParser.Parse("CAFFE", linePrice).Ambiguous);
    }

    [Fact]
    public void Parse_DoesNotTreatANumberInsideTheNameAsAQuantity()
    {
        var parsed = ItemNameParser.Parse("ACQUA 1,5L", 0.50m);

        Assert.Equal(new ParsedItem("ACQUA 1,5L", 1, 0.50m, false), parsed);
    }

    [Theory]
    [InlineData("\u0666 CAFFE")]          // Arabic-Indic six, as OCR sometimes reads a digit
    [InlineData("CAFFE \u0661.\u0664\u0660")]
    [InlineData("CAFFE 3 X \u0661.20")]
    public void Parse_TreatsNonAsciiDigitsAsText(string name)
    {
        var parsed = ItemNameParser.Parse(name, 1.20m);

        Assert.Equal(1, parsed.Quantity);
        Assert.Equal(1.20m, parsed.UnitPrice);
    }

    [Fact]
    public void Parse_HandlesAMissingName()
    {
        Assert.Equal("", ItemNameParser.Parse(null, 1m).Key);
    }
}
