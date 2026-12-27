use gtk4::glib;
use serde_json::{Value,json};
use std::{fs,path::PathBuf};

pub fn root()->PathBuf { glib::user_config_dir().join("AnkiStreak") }
pub fn save(p:&Value)->std::io::Result<()>{
    fs::create_dir_all(root())?;
    let mut f=tempfile::NamedTempFile::new_in(root())?;
    serde_json::to_writer(&mut f,p)?;
    f.persist(root().join("desktop.json"))?;
    Ok(())
}
pub fn load()->Value {
    if let Ok(bytes)=fs::read(root().join("desktop.json")){
        if let Ok(v @ Value::Object(_))=serde_json::from_slice(&bytes){return v}
    }
    let policy=&crate::catalog()["policy"];
    let mut prefs=json!({"character":"miku","transparency":0,"compactLayout":"current","tallLayout":"current",
        "automatic":true,"tall":false,"pinned":false,"positionLocked":false,"excluded":[],"position":[1,0],
        "reviewTarget":policy["reviewTarget"].to_string(),"newTarget":policy["newTarget"].to_string(),"streakTarget":policy["streakTarget"].to_string(),"notifications":"off","animate":"on","milestone":"firstReview",
        "onboarding":"complete"});
    if let Ok(text)=fs::read_to_string(root().join("anki-streak.conf")){
        for (key,value) in text.lines().filter_map(|s|s.split_once('=')){
            let value=value.trim_matches('"');
            prefs[key]=match key {
                "pinned"|"positionLocked"|"automatic"|"tall"=>json!(value=="true"),
                "character"|"compactLayout"|"tallLayout"|"milestone"|"reviewTarget"|"newTarget"|"streakTarget"|"lastNotificationDay"|"profile"|"friendsProfile"=>json!(value),
                "transparency"=>json!(value.parse::<u32>().unwrap_or_default().min(100)),
                "notifications"=>json!(if value=="true"{"on"}else{"off"}),
                "excludedIds"=>{prefs["excluded"]=json!(value.split(',').map(str::trim).filter(|s|!s.is_empty()).collect::<Vec<_>>());continue},
                "snapshot"=>json!(value.replace("\\\"","\"").replace("\\\\","\\")),
                "compactSize"|"tallSize"|"position"=>match pair(value){Some(v)=>json!(v),None=>continue},
                _=>continue,
            };
        }
    }
    prefs
}

// QSettings stored QSizeF and QPointF as a type tag and two big-endian doubles.
fn pair(s:&str)->Option<[f64;2]>{
    let mut chars=s.strip_prefix("@Variant(")?.strip_suffix(')')?.bytes().peekable();
    let mut bytes=vec![];
    while let Some(c)=chars.next(){
        bytes.push(if c!=b'\\'{c}else{match chars.next()?{
            b'x'=>{let mut n=0u8;while let Some(d)=chars.peek().and_then(|c|(*c as char).to_digit(16)){n=n.checked_mul(16)?.checked_add(d as u8)?;chars.next();}n},
            b'0'=>0,b'n'=>10,b't'=>9,b'r'=>13,b'b'=>8,b'f'=>12,b'a'=>7,b'v'=>11,c=>c
        }});
    }
    let x=f64::from_be_bytes(bytes.get(4..12)?.try_into().ok()?);
    let y=f64::from_be_bytes(bytes.get(12..20)?.try_into().ok()?);
    (x.is_finite()&&y.is_finite()).then_some([x,y])
}
pub fn size(p:&Value)->[i32;2]{
    let tall=p["tall"]==true;
    let dims=&p[if tall{"tallSize"}else{"compactSize"}];
    let default=[380,if tall{225}else{165}];
    std::array::from_fn(|i|dims[i].as_f64().filter(|x|*x>0.).map_or(default[i],|x|x as i32))
}
pub fn palette<'a>(characters:&'a Value,id:&str)->Option<&'a str>{
    characters.as_array()?.iter().find(|entry|entry["id"].as_str()==Some(id))?["palette"].as_str()
}
pub fn study(p:&Value)->Value {
    let mut data=json!({});
    for k in ["reviewTarget","newTarget","streakTarget","milestone","notifications","lastNotificationDay","animate","lastCelebrationDay","excluded"]{
        if !p[k].is_null(){data[k]=p[k].clone()}
    }
    data
}
pub fn snapshot(p:&Value,activity:&Value,account:bool,characters:&Value)->Value{
    let [width,height]=size(p);
    let mut strings=json!({});
    for (key,v) in p.as_object().unwrap(){
        match key.as_str(){
            "snapshot"|"profile"|"lastNotificationDay"|"lastCelebrationDay"|"pendingCelebration"=>continue,
            "compactLayout"=>strings["layout-compact"]=v.clone(),
            "tallLayout"=>strings["layout-tall"]=v.clone(),
            _ if v.is_string()=>strings[key]=v.clone(),
            _ if v.is_boolean()=>strings[key]=json!(if v==true{"on"}else{"off"}),
            _=>()
        }
    }
    let sizes=json!([{"id":1,"width":width,"height":height,"size":if p["tall"]==true{"tall"}else{"compact"}}]);
    let mut value=json!({"activity":activity,"prefs":strings,"sizes":sizes,"notificationsAllowed":true,
        "accessibilityEnabled":true,"accessibilityConnected":true,"firstInstall":0,"lastUpdate":1,
        "automatic":p["automatic"],"lastCheck":p["lastCheck"].as_i64().unwrap_or_default(),"signedIn":account,
        "dark":gtk4::Settings::default().is_some_and(|s|s.is_gtk_application_prefer_dark_theme()),
        "theme":p["character"],"transparency":p["transparency"],"excluded":p["excluded"],"customCharacters":characters});
    if let Some(day)=p["pendingCelebration"].as_str(){value["pendingCelebration"]=json!(day)}
    value
}
