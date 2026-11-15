namespace ReceiptLoader.Analyzer.Model
{
    public class ShopInfo
    {
        public string Name { get; set; }
        public string Owner { get; set; }
        public string Address { get; set; }
        public string City { get; set; }
        public string PhoneNumber { get; set; }
        public string VAT { get; set; }
    }
    public class StorageFile
    {
        public string BucketName { get; set; }
        public string FilePath { get; set; }
    }
}
