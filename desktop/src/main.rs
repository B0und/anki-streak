mod anki;
mod art;
mod card;
mod service;
mod settings;
mod widget;
use art::portrait;
use gtk4::{Application,ApplicationWindow,gio,glib,prelude::*};
use nsh_engine::HostCall;
use nsh_platform_linux::{AppView,AppOptions,Bundle};
use serde_json::{Value,json};
use std::{rc::Rc,sync::OnceLock,process::Command,time::Duration};

fn catalog()->&'static Value{
    static DATA:OnceLock<Value>=OnceLock::new();
    DATA.get_or_init(||serde_json::from_str(include_str!("../build/catalog.json")).unwrap())
}
pub fn labels_for(language:Option<&str>)->&'static Value{
    let locale=match language{
        Some("ru")=>"ru",
        Some("en")=>"en",
        _=>if glib::language_names().first().is_some_and(|s|s.starts_with("ru")){"ru"}else{"en"},
    };
    &crate::catalog()[locale]
}
pub fn labels()->&'static Value{labels_for(None)}
enum Event{
    Call(HostCall),Service(Value),Closed,Show,Pin,Hide,Move(Value,Value),
    Changed,Refresh,Result(Value),UpdateTick,
}
struct Desktop{
    window:ApplicationWindow,
    widget:widget::Widget,
    view:Option<Rc<AppView>>,
    tx:async_channel::Sender<Event>,
    service:Option<service::Service>,
    prefs:Value,
    activity:Value,
    characters:Value,
    account:bool,
    epoch:u64,
    session:Option<String>,
    monitor:Option<gio::FileMonitor>,
    revision:Value,
    timer:Option<glib::SourceId>,
    update_timer:Option<glib::SourceId>,
    invalidated:bool,
    dark:Option<bool>,
    busy:bool,
    pending:bool,
}
impl Desktop{
    fn show(&mut self){
        if self.dark.is_none(){
            self.dark=Some(gtk4::Settings::default().is_some_and(|s|s.is_gtk_application_prefer_dark_theme()));
        }
        if self.view.is_none(){
            if self.service.is_none(){
                self.service=service::Service::start(self.tx.clone()).map_err(|e|eprintln!("Bun service: {e}")).ok();
            }
            let view=AppView::new(AppOptions{app_id:"com.ankistreak.anime".into(),title:"Anki Streak".into(),..Default::default()});
            art::register(&view);
            let host=view.host();
            host.set_params(json!({"desktop":true}).as_object().unwrap().clone());
            for name in ["connect","action","friends","characterAsset"]{
                let tx=self.tx.clone();
                host.handle(name,move|call|{let _=tx.try_send(Event::Call(call));});
            }
            self.window.set_child(Some(&view.widget()));
            let bundle=Bundle::source(include_str!("../build/shell/bundle.js").to_owned())
                .with_app_id(Some("com.ankistreak.anime"))
                .with_capabilities_json(Some(include_str!("../build/shell/capabilities.json"))).unwrap();
            view.load(bundle.into());
            self.view=Some(view);
        }
        self.window.present();
        if self.update_timer.is_none(){
            let tx=self.tx.clone();
            self.update_timer=Some(glib::timeout_add_seconds_local(300,move||{
                let _=tx.try_send(Event::UpdateTick);
                glib::ControlFlow::Continue
            }));
        }
        if self.activity["kind"]!="ready"||self.revision.is_null(){self.refresh(false)}
    }
    fn send(&self,event:&str,value:Value){
        if let Some(view)=&self.view{let _=view.host().send(event,value);}
    }
    fn snapshot(&self)->Value{
        settings::snapshot(&self.prefs,&self.activity,self.account,&self.characters,self.dark.unwrap_or(false))
    }
    fn publish(&self){
        let mut prefs=self.prefs.clone();
        let id=self.prefs["character"].as_str().unwrap_or("miku");
        if let Some(palette)=settings::palette(&self.characters,id){prefs["palette"]=json!(palette)}
        self.widget.update(&prefs,&self.activity);
        self.send("snapshot",self.snapshot());
    }
    fn save(&self){
        if let Err(e)=settings::save(&self.prefs){eprintln!("Settings: {e}");self.send("actionError",json!("widgetSettings"))}
        self.publish();
    }
    fn schedule(&mut self,seconds:u64){
        if let Some(t)=self.timer.take(){t.remove()}
        let tx=self.tx.clone();
        self.timer=Some(glib::timeout_add_local_once(Duration::from_secs(seconds),move||{let _=tx.try_send(Event::Refresh);}));
    }
    fn refresh(&mut self,force:bool){
        if self.busy{self.pending|=force;return}
        self.busy=true;
        self.invalidated=false;
        let prefs=settings::study(&self.prefs);
        let saved=self.prefs["snapshot"].as_str().unwrap_or_default().to_owned();
        let profile=self.prefs["profile"].as_str().unwrap_or_default().to_owned();
        let revision=self.revision.clone();
        let tx=self.tx.clone();
        std::thread::spawn(move||{
            let result=anki::refresh(prefs,saved,force,profile,revision);
            let _=tx.send_blocking(Event::Result(result));
        });
    }
    fn result(&mut self,mut activity:Value){
        self.busy=false;
        if self.pending{self.pending=false;self.refresh(true);return}
        let stale=self.invalidated;
        self.invalidated=false;
        let interval=catalog()["studyPolicy"]["refreshIntervalMinutes"].as_u64().unwrap()*60;
        if stale{self.schedule(30)}else{self.schedule(interval)}
        let revision=activity["revision"].take();
        if let Some(path)=revision["path"].as_str() && (self.revision["path"]!=path || self.monitor.is_none()){
            let file=gio::File::for_path(path);
            let wal=gio::File::for_path(format!("{path}-wal"));
            self.monitor=file.parent().and_then(|dir|dir.monitor_directory(gio::FileMonitorFlags::NONE,gio::Cancellable::NONE).ok());
            if let Some(m)=&self.monitor{
                let tx=self.tx.clone();
                m.connect_changed(move|_,f,other,_|{
                    if [Some(f),other].into_iter().flatten().any(|f|f.equal(&file)||f.equal(&wal)){
                        let _=tx.try_send(Event::Changed);
                    }
                });
            }
        }
        self.revision=if !stale&&self.monitor.is_some(){revision}else{Value::Null};
        let policy=activity["policy"].take();
        if policy["snapshot"].is_string(){
            if self.prefs["profile"]!=activity["profile"]{self.prefs["lastNotificationDay"]=json!("")}
            self.prefs["profile"]=activity["profile"].clone();
            self.prefs["snapshot"]=policy["snapshot"].clone();
        }
        let reward=&policy["reward"];
        if reward["animate"]==true{
            self.prefs["lastCelebrationDay"]=reward["day"].clone();
            self.prefs["pendingCelebration"]=reward["day"].clone();
        }
        if reward["notification"]==true{
            let labels=crate::labels_for(self.prefs["language"].as_str());
            let note=gio::Notification::new(labels["rewardToast"].as_str().unwrap());
            note.set_body(labels["cheers"].as_str());
            self.window.application().unwrap().send_notification(Some("reward"),&note);
            self.prefs["lastNotificationDay"]=reward["day"].clone();
        }
        self.prefs["sharing"]=json!(activity["kind"]=="ready" && self.prefs["profile"]==self.prefs["friendsProfile"]);
        self.prefs["lastCheck"]=json!(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d|d.as_millis() as i64).unwrap_or_default());
        self.activity=activity;
        self.save();
        self.send("studyRead",json!({"success":self.activity["kind"]=="ready","activity":self.activity}));
    }
    fn guard(&mut self,session:Option<String>){
        self.session=session;
        if let Some(service)=&mut self.service{
            let _=service.send(json!({"action":"guard","value":self.session}));
        }
    }
    fn call(&mut self,call:HostCall){
        let data=call.data();
        match call.name(){
            "connect"=>return call.resolve(self.snapshot()),
            "friends"|"characterAsset"=>{
                if call.name()=="characterAsset" && (self.session.is_none()||data["sessionId"].as_str()!=self.session.as_deref()){
                    return call.reject("Session expired")
                }
                if let Some(service)=&mut self.service{return service.request(call)}
                return call.reject("Service unavailable")
            }
            _=>()
        }
        let key=data["id"].as_str().unwrap_or_default();
        let value=&data["value"];
        let mut reply=Value::Null;
        let mut save=true;
        match key{
            "refresh"=>{self.refresh(true);save=false}
            "studyTick"=>{self.refresh(false);save=false}
            "open"|"permission"=>{
                use std::os::unix::process::CommandExt;
                match Command::new("anki").process_group(0).spawn(){
                    Ok(mut child)=>{std::thread::spawn(move||{let _=child.wait();});}
                    Err(_)=>self.send("actionError",json!("open")),
                }
                save=false
            }
            "exit"=>{self.window.close();save=false}
            "share"=>{self.window.clipboard().set_text(value.as_str().unwrap_or_default());save=false}
            "shareProfile" if self.activity["kind"]=="ready"=>{
                self.prefs["friendsProfile"]=self.prefs["profile"].clone();
                self.prefs["sharing"]=json!(true);
                self.send("snapshot",self.snapshot());
                self.send("studyRead",json!({"success":true,"activity":self.activity}));
            }
            "decks"=>{
                let decks=self.activity["decks"].as_object().map(|d|d.iter().map(|(id,name)|json!({"id":id,"name":name})).collect::<Vec<_>>());
                self.send("decks",json!(decks));save=false
            }
            "agentBegin" if self.window.is_visible()=>{
                self.epoch+=1;self.guard(None);reply=json!(self.epoch);save=false
            }
            "consumeCelebration"=>{
                if let Some(object)=self.prefs.as_object_mut(){object.remove("pendingCelebration");}
            }
            "agentGuard" if data["epoch"]==self.epoch && self.window.is_visible()=>{
                self.guard(value.as_str().map(str::to_owned));save=false
            }
            "widgetSettings"=>{
                if let Some(id)=data["sessionId"].as_str() && (Some(id)!=self.session.as_deref()||data["deadline"].as_i64().unwrap_or_default()<=glib::real_time()/1000){
                    return call.reject("Session expired")
                }
                if let Some(theme)=value["theme"].as_str(){
                    if catalog()["characters"][theme].is_null()&&!self.characters.as_array().unwrap().iter().any(|entry|entry["id"]==theme){return call.reject("Unknown character")}
                    self.prefs["character"]=json!(theme);
                }
                if let Some(t)=value["transparency"].as_u64(){self.prefs["transparency"]=json!(t.min(100))}
                reply=json!({"theme":self.prefs["character"],"transparency":self.prefs["transparency"]});
            }
            "pin"=>self.prefs["pinned"]=json!(self.prefs["pinned"]!=true),
            "size"=>self.prefs["tall"]=json!(value=="tall"),
            "lock"=>self.prefs["positionLocked"]=json!(self.prefs["positionLocked"]!=true),
            "resetSize"=>{let k=self.size_key();self.prefs[k]=Value::Null}
            "resetPosition"=>self.prefs["position"]=json!([1,0]),
            "layout-compact"=>self.prefs["compactLayout"]=value.clone(),
            "layout-tall"=>self.prefs["tallLayout"]=value.clone(),
            "autoDownload"=>self.prefs["automatic"]=json!(value=="on"),
            "goals"=>{
                for k in ["reviewTarget","newTarget"]{self.prefs[k]=value[k].clone()}
                self.refresh(true);
            }
            "excluded"|"streakTarget"|"milestone"|"notifications"=>{self.prefs[key]=value.clone();self.refresh(true)}
            "language"|"appearance"|"animate"|"earned-achievements"|"onboarding"=>self.prefs[key]=value.clone(),
            "check"|"install"=>{
                if let Some(service)=&mut self.service{
                    let _=service.send(json!({"action":key,"value":value}));
                }else{self.send("linuxUpdate",json!({"status":"error"}))}
                save=false
            }
            "restart"=>{
                use std::os::unix::process::CommandExt;
                if let Ok(path)=std::env::current_exe(){
                    let _=Command::new(path.to_string_lossy().trim_end_matches(" (deleted)")).exec();
                }
                return call.reject("Restart failed")
            }
            _=>return call.reject("Unknown action")
        }
        if save{self.save()}
        call.resolve(reply);
    }
    fn size_key(&self)->&'static str{if self.prefs["tall"]==true{"tallSize"}else{"compactSize"}}
    fn service_event(&mut self,msg:Value){
        let v=&msg["value"];
        let event=msg["event"].as_str().unwrap_or_default();
        match event{
            "browser"=>{
                if let Some(url)=v.as_str() && url.starts_with("http://localhost:43829/"){
                    let _=gio::AppInfo::launch_default_for_uri(url,gio::AppLaunchContext::NONE);
                }
            }
            "characters"=>{self.characters=v.clone();self.publish()}
            "account"=>{
                let previous=self.account;
                self.account=v["signedIn"]==true;
                let login=v["login"]==true&&self.account;
                if login{
                    self.prefs["friendsProfile"]=self.prefs["profile"].clone();
                }
                if !self.account{self.prefs["friendsProfile"]=json!("")}
                self.prefs["sharing"]=json!(self.activity["kind"]=="ready"&&self.prefs["profile"]==self.prefs["friendsProfile"]);
                self.save();
                if self.activity["kind"]=="ready"&&self.account&&(login||!previous){
                    self.send("studyRead",json!({"success":true,"activity":self.activity}));
                }
            }
            "update"=>{self.send("linuxUpdate",v.clone());}
            "reply"=>if let Some(s)=&mut self.service{s.reply(v)},
            "portrait"|"preview"=>if let Some(s)=&mut self.service{
                let _=s.send(json!({"action":"reply","id":v["id"],"value":art::process(event,v,&self.characters).unwrap_or_default()}));
            }
            _=>()
        }
    }
    fn event(&mut self,e:Event){
        match e{
            Event::Show=>self.show(),
            Event::Hide=>{
                if let Some(t)=self.update_timer.take(){t.remove()}
                self.window.set_visible(false);
                self.epoch+=1;self.guard(None);
                if let Some(view)=self.view.take(){view.stop();self.window.set_child(None::<&gtk4::Widget>);}
                if self.prefs["pinned"]!=true{self.window.application().unwrap().quit()}
            }
            Event::Pin=>{self.prefs["pinned"]=json!(true);self.save()}
            Event::Move(pos,size)=>{
                self.prefs["position"]=pos;
                let key=self.size_key();self.prefs[key]=size;self.save()
            }
            Event::Changed=>{self.invalidated=true;self.revision=Value::Null;self.schedule(30)}
            Event::Refresh=>{self.timer=None;self.refresh(self.revision.is_null())}
            Event::Result(result)=>self.result(result),
            Event::UpdateTick=>self.send("updateTick",json!(true)),
            Event::Call(call)=>self.call(call),
            Event::Service(msg)=>self.service_event(msg),
            Event::Closed=>{self.service=None;self.send("linuxUpdate",json!({"status":"error"}))}
        }
    }
}
fn start(app:&Application,tx:async_channel::Sender<Event>,rx:async_channel::Receiver<Event>){
    let provider=gtk4::CssProvider::new();
    provider.load_from_string("window.streak-layer { background: transparent; box-shadow: none; }");
    gtk4::style_context_add_provider_for_display(&gtk4::gdk::Display::default().unwrap(),&provider,gtk4::STYLE_PROVIDER_PRIORITY_APPLICATION);
    let window=ApplicationWindow::builder().application(app).title("Anki Streak").default_width(830).default_height(635).build();
    window.set_icon_name(Some("com.ankistreak.anime"));
    window.set_size_request(480,380);
    let close=tx.clone();
    window.connect_close_request(move|_|{let _=close.try_send(Event::Hide);glib::Propagation::Stop});
    let quit=gio::SimpleAction::new("quit",None);
    let app_clone=app.clone();
    quit.connect_activate(move|_,_|app_clone.quit());
    app.add_action(&quit);
    app.set_accels_for_action("app.quit",&["<Primary>q"]);
    let mut desktop=Desktop{window,widget:widget::Widget::new(app,tx.clone()),view:None,tx,
        service:None,prefs:settings::load(),account:false,characters:json!([]),epoch:0,session:None,
        monitor:None,revision:Value::Null,timer:None,update_timer:None,invalidated:false,dark:None,busy:false,pending:false,activity:json!({"kind":"loading"})};
    desktop.publish();
    desktop.refresh(false);
    glib::spawn_future_local(async move{while let Ok(event)=rx.recv().await{desktop.event(event)}});
}
fn main()->glib::ExitCode{
    struct Logger; impl log::Log for Logger{fn enabled(&self,_:&log::Metadata)->bool{true}fn log(&self,r:&log::Record){eprintln!("{}: {}",r.target(),r.args())}fn flush(&self){}} log::set_logger(&Logger).unwrap();log::set_max_level(log::LevelFilter::Warn);
    nsh_platform_linux::set_ui_sets(vec![nsh_base::registry_of([nsh_base::parts::core as nsh_base::parts::Part,nsh_base::parts::overlays])]);
    glib::set_application_name("Anki Streak");
    let app=Application::builder().application_id("com.ankistreak.anime").flags(gio::ApplicationFlags::HANDLES_COMMAND_LINE).build();
    let (tx,rx)=async_channel::unbounded();
    let sender=tx.clone();
    app.connect_startup(move|app|start(app,sender.clone(),rx.clone()));
    app.connect_command_line(move|_,cmd|{
        let widget=cmd.arguments().iter().any(|arg|arg=="--widget");
        let _=tx.try_send(if widget{Event::Pin}else{Event::Show});glib::ExitCode::SUCCESS
    });
    app.run()
}
