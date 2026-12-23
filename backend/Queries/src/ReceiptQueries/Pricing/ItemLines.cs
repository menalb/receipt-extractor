using System.Collections.Generic;
using System.Linq;

using ReceiptQueries.Model;

namespace ReceiptQueries.Pricing;

/// <summary>One receipt line, parsed, with the receipt it comes from.</summary>
public record ItemLine(string ReceiptId, string Day, string Shop, string RawName, decimal LinePrice, ParsedItem Parsed);

public static class ItemLines
{
    /// <summary>Every named line of the given receipts, parsed. Lines without a name or whose name is only a quantity/price are skipped.</summary>
    public static IEnumerable<ItemLine> From(IEnumerable<ReceiptDocument> receipts) =>
        from receipt in receipts
        from item in receipt.Items ?? Enumerable.Empty<ReceiptItemDocument>()
        where !string.IsNullOrWhiteSpace(item.Name)
        let price = item.Price ?? 0
        let parsed = ItemNameParser.Parse(item.Name, price)
        where parsed.Key.Length > 0
        select new ItemLine(receipt.Id, receipt.Day, receipt.Shop?.Name, item.Name, price, parsed);
}
