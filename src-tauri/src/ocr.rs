// Finds the words in a picture with macOS Vision, on this Mac, and where each Chinese character stands.
#[derive(serde::Serialize, Debug)]
pub struct Mark {
    text: String,
    /// Left, top, width and height, as parts of the picture's size.
    #[serde(rename = "box")]
    place: [f64; 4],
}
#[derive(serde::Serialize, Debug)]
pub struct Line {
    text: String,
    marks: Vec<Mark>,
}
const MOST: usize = 40 * 1024 * 1024;

#[tauri::command]
pub async fn read_picture(request: tauri::ipc::Request<'_>) -> Result<Vec<Line>, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("Expected a picture.".into()) };
    if bytes.is_empty() || bytes.len() > MOST { return Err("Pictures can be up to 40 MB.".into()); }
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || read(&bytes)).await.map_err(|e| e.to_string())?
}
fn is_han(c: char) -> bool {
    matches!(c, '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' | '\u{f900}'..='\u{faff}' | '\u{20000}'..='\u{323af}' | '々' | '〇')
}
#[cfg(target_os = "macos")]
pub fn read(bytes: &[u8]) -> Result<Vec<Line>, String> {
    use objc2::{rc::autoreleasepool, AnyThread};
    use objc2_foundation::{NSArray, NSData, NSDictionary, NSRange, NSString};
    use objc2_vision::{VNImageRequestHandler, VNRecognizeTextRequest, VNRequest, VNRequestTextRecognitionLevel};
    autoreleasepool(|_| unsafe {
        let request = VNRecognizeTextRequest::new();
        request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
        request.setRecognitionLanguages(&NSArray::from_retained_slice(&[NSString::from_str("zh-Hans"), NSString::from_str("en-US")]));
        let handler = VNImageRequestHandler::initWithData_options(VNImageRequestHandler::alloc(), &NSData::with_bytes(bytes), &NSDictionary::new());
        let asked: &VNRequest = &request;
        handler.performRequests_error(&NSArray::from_slice(&[asked])).map_err(|e| e.localizedDescription().to_string())?;
        let mut lines = Vec::new();
        for found in request.results().iter().flat_map(|r| r.iter()) {
            let Some(best) = found.topCandidates(1).firstObject() else { continue };
            let text = best.string().to_string();
            let (mut marks, mut at) = (Vec::new(), 0);
            for c in text.chars() {
                let range = NSRange::new(at, c.len_utf16());
                at += c.len_utf16();
                if !is_han(c) { continue }
                let Ok(spot) = best.boundingBoxForRange_error(range) else { continue };
                // Vision counts from the bottom of the picture.
                let r = spot.boundingBox();
                let round = |v: f64| (v.clamp(0.0, 1.0) * 100_000.0).round() / 100_000.0;
                marks.push(Mark { text: c.to_string(), place: [round(r.origin.x), round(1.0 - r.origin.y - r.size.height), round(r.size.width), round(r.size.height)] });
            }
            lines.push(Line { text, marks });
        }
        Ok(lines)
    })
}
#[cfg(not(target_os = "macos"))]
pub fn read(_: &[u8]) -> Result<Vec<Line>, String> {
    Err("Reading words in pictures works on a Mac for now.".into())
}
