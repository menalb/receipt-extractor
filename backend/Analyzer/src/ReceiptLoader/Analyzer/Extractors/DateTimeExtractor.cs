using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Amazon.Textract.Model;

namespace ReceiptLoader.Analyzer.Extractors
{
    public class DateTimeExtractor
    {
        public static DateTime? Extract(IEnumerable<Line> lines)
        {
            var docLineContains = new string[] { "DOCUMENTO N", "DOC." };
            var culture = new CultureInfo("it-IT");
            var docLine = lines.TakeWhile(line => !(docLineContains.Any(c => line.Text.ToUpper().Contains(c)))).LastOrDefault();
            DateTime dt = DateTime.Now;
            try
            {
                string dateText = $"{docLine.Words[0].Text} {docLine.Words[1]?.Text}";

                if (DateTime.TryParseExact(dateText, "dd-MM-yyyy HH:mm", culture, DateTimeStyles.AllowWhiteSpaces, out dt))
                {
                    return dt;
                }
                if (DateTime.TryParseExact(dateText, "dd/MM/yy HH:mm", culture, DateTimeStyles.AllowWhiteSpaces, out dt))
                {
                    return dt;
                }
            }
            catch
            {

            }

            return null;
        }


    }
}