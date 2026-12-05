using System.Threading.Tasks;
using ReceiptCommand.Model;

namespace ReceiptCommands.Handlers;

public record UpdateReceiptCommand(string ReceiptId, ReceiptDetails ReceiptDetails);

public class UpdateReceiptCommandHandler : BaseReceiptCommandHandler, ICommandHandler<UpdateReceiptCommand, ReceiptId>
{
    private readonly ISaveReceiptsGateway _receiptGateway;

    public UpdateReceiptCommandHandler(ISaveReceiptsGateway receiptGateway)
    {
        _receiptGateway = receiptGateway;
    }

    public async Task<ReceiptId> Handle(string userId, UpdateReceiptCommand command)
    {
        var updateReceipt = MapCommand(userId, command.ReceiptId, command.ReceiptDetails);

        var updated = await _receiptGateway.UpdateAsync(updateReceipt);
        // null = no receipt with this id for this user (not found, or someone else's).
        if (!updated)
        {
            return null;
        }

        return new ReceiptId(command.ReceiptId);
    }
}
