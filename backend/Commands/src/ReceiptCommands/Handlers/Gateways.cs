using ReceiptCommand.Model;
using System.Threading.Tasks;

namespace ReceiptCommands.Handlers;

public interface ISaveReceiptsGateway
{
    /// <summary>Stores a new receipt (its id is generated server-side).</summary>
    Task RegisterAsync(SaveReceiptDetails receiptDetails);

    /// <summary>
    /// Changes the user-editable fields of an existing receipt owned by <c>receiptDetails.UserId</c>.
    /// Never creates a receipt and never touches system fields (image, job_id, owner).
    /// Returns false when no such receipt exists for that user.
    /// </summary>
    Task<bool> UpdateAsync(SaveReceiptDetails receiptDetails);
}
