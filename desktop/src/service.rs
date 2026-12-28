use crate::Event;
use std::{io::{Write,BufReader,BufRead},process::{Child,ChildStdin,Command,Stdio},collections::HashMap};
use nsh_engine::HostCall;
use serde_json::{json,Value};

pub struct Service{
    child:Child,
    _dir:tempfile::TempDir,
    input:ChildStdin,
    next:u64,
    pending:HashMap<u64,HostCall>,
}
impl Drop for Service{
    fn drop(&mut self){let _=self.child.kill();let _=self.child.wait();}
}
impl Service{
    pub fn start(tx:async_channel::Sender<Event>)->std::io::Result<Self>{
        let dir=tempfile::tempdir()?;
        let path=dir.path().join("services.mjs");
        std::fs::write(&path,include_bytes!("../build/services.mjs"))?;
        let mut child=Command::new("bun").args(["--no-install","--no-env-file"]).arg(path)
            .arg(std::env::current_exe()?).current_dir(dir.path())
            .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn()?;
        let output=child.stdout.take().unwrap();
        let input=child.stdin.take().unwrap();
        std::thread::spawn(move||{
            for line in BufReader::new(output).lines().map_while(Result::ok){
                if let Ok(msg)=serde_json::from_str(&line) && tx.send_blocking(Event::Service(msg)).is_err(){return}
            }
            let _=tx.send_blocking(Event::Closed);
        });
        let mut service=Self{child,_dir:dir,input,next:0,pending:HashMap::new()};
        service.send(json!({"action":"init"}))?;
        Ok(service)
    }
    pub fn send(&mut self,msg:Value)->std::io::Result<()>{writeln!(self.input,"{msg}")}
    pub fn request(&mut self,call:HostCall){
        self.next+=1;
        if self.send(json!({"id":self.next,"action":call.name(),"data":call.data()})).is_err(){
            call.reject("Service unavailable");
        }else{self.pending.insert(self.next,call);}
    }
    pub fn reply(&mut self,v:&Value){
        if let Some(call)=self.pending.remove(&v["id"].as_u64().unwrap_or_default()){
            if v["error"]==true{call.reject("Request failed")}else{call.resolve(v["result"].clone())}
        }
    }
}
