using System;
using System.Collections.Generic;
using System.Linq;
using Amazon.Textract.Model;

namespace ReceiptLoader.Tests
{
    /// <summary>
    /// Builds a synthetic Textract block graph (PAGE / LINE / WORD / TABLE / CELL with CHILD
    /// relationships), shaped like a GetDocumentAnalysis response. No real receipt data.
    /// </summary>
    public class TextractBlocks
    {
        private readonly List<Block> _blocks = new();
        private int _nextId;

        public TextractBlocks()
        {
            _blocks.Add(new Block { Id = NewId(), BlockType = "PAGE", Geometry = Geo() });
        }

        public TextractBlocks Line(string text)
        {
            var words = text.Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(Word).ToList();
            _blocks.Add(new Block
            {
                Id = NewId(),
                BlockType = "LINE",
                Text = text,
                Geometry = Geo(),
                Relationships = new List<Relationship> { Child(words) }
            });
            _blocks.AddRange(words);
            return this;
        }

        /// <summary>Adds a table; each row is the list of its cells' text.</summary>
        public TextractBlocks Table(params string[][] rows)
        {
            var cells = new List<Block>();
            var words = new List<Block>();
            for (var r = 0; r < rows.Length; r++)
            {
                for (var c = 0; c < rows[r].Length; c++)
                {
                    var cellWords = rows[r][c].Split(' ', StringSplitOptions.RemoveEmptyEntries).Select(Word).ToList();
                    words.AddRange(cellWords);
                    cells.Add(new Block
                    {
                        Id = NewId(),
                        BlockType = "CELL",
                        RowIndex = r + 1,
                        ColumnIndex = c + 1,
                        Geometry = Geo(),
                        Relationships = new List<Relationship> { Child(cellWords) }
                    });
                }
            }

            _blocks.Add(new Block
            {
                Id = NewId(),
                BlockType = "TABLE",
                Geometry = Geo(),
                Relationships = new List<Relationship> { Child(cells) }
            });
            _blocks.AddRange(cells);
            _blocks.AddRange(words);
            return this;
        }

        public List<Block> Build() => _blocks.ToList();

        private Block Word(string text) =>
            new() { Id = NewId(), BlockType = "WORD", Text = text, Geometry = Geo() };

        private static Relationship Child(IEnumerable<Block> children) =>
            new() { Type = "CHILD", Ids = children.Select(b => b.Id).ToList() };

        private static Geometry Geo() => new()
        {
            BoundingBox = new BoundingBox { Left = 0, Top = 0, Width = 1, Height = 1 },
            Polygon = new List<Point>()
        };

        private string NewId() => $"b{_nextId++}";
    }
}
