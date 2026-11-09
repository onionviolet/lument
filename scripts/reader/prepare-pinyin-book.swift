// Render a PDF page range and locate Chinese words using macOS Vision offline.
import AppKit
import PDFKit
import Vision

struct Line: Encodable {
    let text: String
    let boxes: [[Double]?]
}

struct Page: Encodable {
    let number: Int
    let image: String
    let lines: [Line]
}

struct Chapter: Encodable {
    let title: String
    let pages: [Page]
}

struct Correction: Decodable {
    let page: Int
    let from: String
    let to: String
}

func prepare() throws {
    let args = Array(CommandLine.arguments.dropFirst())
    guard (6...7).contains(args.count), let first = Int(args[1]), let last = Int(args[2]),
          let printed = Int(args[3]), first > 0, first <= last, printed > 0,
          let pdf = PDFDocument(url: URL(fileURLWithPath: args[0])), last <= pdf.pageCount,
          args[5].hasSuffix(".pinyin.json") else {
        throw NSError(domain: "Usage: swift prepare-pinyin-book.swift PDF FIRST_PDF_PAGE LAST_PDF_PAGE FIRST_PRINTED_PAGE TITLE OUTPUT.pinyin.json [CORRECTIONS.json]", code: 1)
    }
    let output = URL(fileURLWithPath: args[5])
    let corrections = args.count == 7
        ? try JSONDecoder().decode([Correction].self, from: Data(contentsOf: URL(fileURLWithPath: args[6])))
        : []
    guard corrections.allSatisfy({ !$0.from.isEmpty && $0.from.count == $0.to.count }) else {
        throw NSError(domain: "OCR corrections must keep the same number of characters to preserve their positions.", code: 1)
    }
    var applied = Set<Int>()
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["zh-Hans", "en-US"]
    let han = try NSRegularExpression(pattern: "\\p{Han}")
    var pages: [Page] = []
    for number in first...last {
        let printedPage = printed + (number - first)
        guard let page = pdf.page(at: number - 1),
              let image = page.thumbnail(of: CGSize(width: 1800, height: 2300), for: .cropBox)
                .cgImage(forProposedRect: nil, context: nil, hints: nil),
              let jpeg = NSBitmapImageRep(cgImage: image).representation(using: .jpeg,
                  properties: [.compressionFactor: 0.8]) else {
            throw NSError(domain: "Could not render PDF page \(number)", code: 1)
        }
        try VNImageRequestHandler(cgImage: image).perform([request])
        var lines: [Line] = []
        for result in request.results ?? [] {
            guard let candidate = result.topCandidates(1).first else { continue }
            let text = candidate.string
            guard han.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) != nil else { continue }
            let boxes = try text.indices.map { index -> [Double]? in
                let end = text.index(after: index)
                guard han.firstMatch(in: text, range: NSRange(index..<end, in: text)) != nil,
                      let bounds = try candidate.boundingBox(for: index..<end)?.boundingBox else { return nil }
                return [bounds.minX, 1 - bounds.maxY, bounds.width, bounds.height].map {
                    (Double($0) * 100000).rounded() / 100000
                }
            }
            var corrected = text
            for (index, correction) in corrections.enumerated()
                where correction.page == printedPage && corrected.contains(correction.from) {
                corrected = corrected.replacingOccurrences(of: correction.from, with: correction.to)
                applied.insert(index)
            }
            lines.append(Line(text: corrected, boxes: boxes))
        }
        pages.append(Page(number: printedPage, image: jpeg.base64EncodedString(), lines: lines))
        print("PDF page \(number): \(lines.count) Chinese text regions")
    }
    guard applied.count == corrections.count else {
        throw NSError(domain: "Some corrections did not match OCR output: \(corrections.indices.filter { !applied.contains($0) })", code: 1)
    }
    let chapter = try JSONEncoder().encode(Chapter(title: args[4], pages: pages))
    guard chapter.count <= 16 * 1024 * 1024 else {
        throw NSError(domain: "Reader file exceeds 16 MiB. Split this range into smaller sections.", code: 1)
    }
    try chapter.write(to: output, options: .atomic)
}

do {
    try prepare()
} catch {
    FileHandle.standardError.write(Data("\(error)\n".utf8))
    exit(1)
}
