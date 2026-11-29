//! Local synchronous Wasm kernel. JS reuses these slots; 256 is a cache size, not a trip limit.
const STRIDE: usize = 48; // 24 sampled latitude/longitude pairs
static mut INPUT: [f64; 256 * STRIDE] = [0.0; 256 * STRIDE];

#[no_mangle]
pub extern "C" fn route_abi() -> u32 { 1 }

#[no_mangle]
pub extern "C" fn route_buffer() -> *mut f64 { (&raw mut INPUT).cast() }

fn coverage(a: &[f64], b: &[f64], tolerance: f64) -> Option<f64> {
    let mut hits = 0;
    for point in a.chunks_exact(2) {
        let (mut hit, mut borderline) = (false, false);
        for seg in b.windows(4).step_by(2) {
            let mx = 111320.0 * ((point[0]+seg[0]+seg[2])/3.0 * std::f64::consts::PI / 180.0).cos();
            let px = (point[1]-seg[1])*mx;
            let py = (point[0]-seg[0])*110540.0;
            let bx = (seg[3]-seg[1])*mx;
            let by = (seg[2]-seg[0])*110540.0;
            let len = bx*bx+by*by;
            let t = if len > 0.0 { ((px*bx+py*by)/len).clamp(0.0,1.0) } else { 0.0 };
            let d = (px-t*bx).hypot(py-t*by);
            if d < tolerance-0.000001 { hit=true; break; }
            if (d-tolerance).abs() <= 0.000001 { borderline=true; }
        }
        if hit { hits+=1; } else if borderline { return None; }
    }
    Some(hits as f64 / (a.len()/2) as f64)
}

#[no_mangle]
pub extern "C" fn route_score(i:u32, na:u32, j:u32, nb:u32, tolerance:f64) -> f64 {
    if i>=256 || j>=256 || na>24 || nb>24 || !tolerance.is_finite() || tolerance<0.0 { return -1.0; }
    if na<2 || nb<2 { return 0.0; }
    let ptr=route_buffer();
    // Bounds checked above. Non-shared Wasm memory; no callbacks or writes while these slices are live.
    let a=unsafe { std::slice::from_raw_parts(ptr.add(i as usize*STRIDE), 2*na as usize) };
    let b=unsafe { std::slice::from_raw_parts(ptr.add(j as usize*STRIDE), 2*nb as usize) };
    match (coverage(a,b,tolerance),coverage(b,a,tolerance)) {
        (Some(x),Some(y)) => x.min(y),
        _ => -1.0, // existing JS decides numerically ambiguous pairs at the inclusive boundary
    }
}
