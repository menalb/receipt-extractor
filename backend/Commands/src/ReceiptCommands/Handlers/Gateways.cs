using ReceiptCommand.Model;
using System.Threading.Tasks;

namespace ReceiptCommands.Handlers;

public interface ISaveReceiptsGateway
{
    Task SaveAsync(SaveReceiptDetails ReceiptDetails);
}
