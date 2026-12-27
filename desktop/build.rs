use std::{env,fs,path::PathBuf};
fn main(){
    let dir=PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap())
        .join("../modules/anki-activity/android/src/main/res/drawable-nodpi");
    println!("cargo:rerun-if-changed={}",dir.display());
    let mut arms=Vec::new();
    for file in fs::read_dir(dir).unwrap(){
        let path=file.unwrap().path();
        let name=path.file_stem().unwrap().to_string_lossy();
        if path.extension().is_some_and(|s|s=="webp")&&(name.ends_with("_waiting")||name.ends_with("_happy")){
            arms.push(format!("{name:?}=>include_bytes!({path:?}),"));
        }
    }
    arms.sort();
    fs::write(PathBuf::from(env::var("OUT_DIR").unwrap()).join("portraits.rs"),
        format!("fn bytes(name:&str)->&'static [u8]{{match name{{{} _=>&[]}}}}",arms.join("\n"))).unwrap();
}
