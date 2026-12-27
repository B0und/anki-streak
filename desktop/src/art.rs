use crate::{card,catalog,settings};
use gtk4::{cairo,gdk_pixbuf::{Pixbuf,Colorspace},glib,prelude::*,DrawingArea,Picture};
use nsh_platform_linux::{AppView,NativeComponent};
use serde_json::{Value,json};
use std::{cell::RefCell,rc::Rc,io::Cursor};

include!(concat!(env!("OUT_DIR"),"/portraits.rs"));

fn drawable(name:&str)->Option<Pixbuf>{
    let (id,face)=name.rsplit_once('_')?;
    if id.starts_with("custom-") && id.len()==39 && id[7..].bytes().all(|c|c.is_ascii_hexdigit()) && matches!(face,"waiting"|"happy"){
        return Pixbuf::from_file(settings::root().join("characters").join(id).join(format!("{face}.png"))).ok()
    }
    let img=image::load_from_memory(bytes(name)).ok()?.into_rgba8();
    let (w,h)=(img.width() as i32,img.height() as i32);
    Some(Pixbuf::from_bytes(&glib::Bytes::from_owned(img.into_raw()),Colorspace::Rgb,true,8,w,h,w*4))
}
pub fn portrait(id:&str,happy:bool)->Option<Pixbuf>{
    let face=if happy{"happy"}else{"waiting"};
    let name=catalog()["characters"][id][face].as_str().map(str::to_owned).unwrap_or_else(||format!("{id}_{face}"));
    thread_local!{static LAST:RefCell<Option<(String,Pixbuf)>>=const{RefCell::new(None)};}
    LAST.with_borrow_mut(|cache|{
        if let Some((key,pix))=cache.as_ref() && key==&name{return Some(pix.clone())}
        let pix=drawable(&name)?;
        *cache=Some((name,pix.clone()));Some(pix)
    })
}
struct Portrait(Picture);
impl NativeComponent for Portrait{
    fn widget(&self)->gtk4::Widget{self.0.clone().upcast()}
    fn set_prop(&mut self,name:&str,v:Option<&Value>){
        if name=="drawable"{self.0.set_paintable(v.and_then(Value::as_str).and_then(drawable).as_ref().map(gtk4::gdk::Texture::for_pixbuf).as_ref())}
    }
}
struct Preview(DrawingArea,Rc<RefCell<Value>>);
impl NativeComponent for Preview{
    fn widget(&self)->gtk4::Widget{self.0.clone().upcast()}
    fn set_prop(&mut self,name:&str,v:Option<&Value>){
        if name=="data"{self.1.replace(v.cloned().unwrap_or_default());self.0.queue_draw()}
    }
}
pub fn register(view:&AppView){
    view.register_component("streak.portrait",Rc::new(|_|Box::new(Portrait(Picture::new()))));
    view.register_component("streak.widget",Rc::new(|_|{
        let area=DrawingArea::new();
        let data=Rc::new(RefCell::new(Value::Null));
        let input=data.clone();
        area.set_draw_func(move|_,cr,w,h|{
            let v=input.borrow();
            if v.is_null(){return}
            let tall=v["size"]=="tall";
            let mut p=v.clone();
            p["character"]=v["theme"].clone();p["palette"]=v["palette"].clone();p["tall"]=json!(tall);
            p["compactLayout"]=v["layout"].clone();p["tallLayout"]=v["layout"].clone();
            p["transparency"]=json!(v["opacity"].as_str().and_then(|s|s.parse::<u32>().ok()).unwrap_or_default());
            card::draw(cr,w.into(),h.into(),&p,&v["activity"]);
        });
        Box::new(Preview(area,data))
    }));
}

pub fn process(event:&str,data:&Value,characters:&Value)->Option<String>{
    let mut out=Cursor::new(Vec::new());
    if event=="portrait"{
        let bytes=glib::base64_decode(data["data"].as_str()?);
        let policy=&catalog()["agentPolicy"];
        if bytes.len()>policy["maxPortraitBytes"].as_u64()? as usize{return None}
        let format=image::guess_format(&bytes).ok()?;
        if !matches!(format,image::ImageFormat::Png|image::ImageFormat::Jpeg|image::ImageFormat::WebP){return None}
        let (w,h)=image::ImageReader::with_format(Cursor::new(&bytes),format).into_dimensions().ok()?;
        if w.min(h)<policy["minEdge"].as_u64()? as u32||w.max(h)>policy["maxEdge"].as_u64()? as u32{return None}
        let edge=policy["storedEdge"].as_u64()? as u32;
        let img=image::load_from_memory_with_format(&bytes,format).ok()?;
        let img=if w.max(h)>edge{img.thumbnail(edge,edge)}else{img};
        img.write_to(&mut out,image::ImageFormat::Png).ok()?;
    }else{
        let sample=&catalog()["previewSample"];
        let (w,h)=(sample["width"].as_i64()? as i32,sample["height"].as_i64()? as i32);
        let surface=cairo::ImageSurface::create(cairo::Format::ARgb32,w,h).ok()?;
        let cr=cairo::Context::new(&surface).ok()?;
        let mut p=json!({"character":data["theme"],"happy":data["happy"],"transparency":data["transparency"],
            "tall":false,"compactLayout":"current","reviewTarget":20,"newTarget":5});
        if let Some(palette)=data["theme"].as_str().and_then(|id|crate::settings::palette(characters,id)){
            p["palette"]=json!(palette);
        }
        card::draw(&cr,w.into(),h.into(),&p,&sample["activity"]);
        #[allow(deprecated)] let pix=gtk4::gdk::pixbuf_get_from_surface(&surface,0,0,w,h)?;
        return Some(glib::base64_encode(&pix.save_to_bufferv("png",&[]).ok()?).to_string())
    }
    Some(glib::base64_encode(&out.into_inner()).to_string())
}
