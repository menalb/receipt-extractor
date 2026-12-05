using System.Threading.Tasks;

namespace ReceiptLoader
{
    /// <summary>Persistence for analysis jobs, raw Textract output and extracted receipts.</summary>
    public interface IReceiptStore
    {
        Task LogInitJobAsync(string jobId, string userId, string fileName);
        Task LogFinishJobAsync(string jobId, string status);
        Task LogRawReceiptAsync(string jobId, string receiptId, string userId, string blocksJson);
        Task StoreReceiptItemsAsync(
            Analyzer.BlockAnalisysResult result,
            string receiptId,
            string userId,
            string jobId,
            string imagePath,
            string thumbnailPath);
    }
}
