use crate::{card,settings,Event};
use gtk4::{prelude::*,cairo,Application,ApplicationWindow,DrawingArea,GestureDrag,EventControllerMotion};
use gtk4_layer_shell::{LayerShell,Layer,Edge,KeyboardMode};
use serde_json::{Value,json};
use std::{cell::{Cell,RefCell},rc::Rc};
type Rect=[i32;4];
type Drag=(Rect,i32,i32);

#[derive(Clone)]
pub struct Widget{
    pub window:ApplicationWindow,
    area:DrawingArea,
    data:Rc<RefCell<(Value,Value)>>,
    drag:Rc<Cell<Option<Drag>>>,
    bounds:Rc<Cell<Rect>>,
    hover:Rc<Cell<bool>>,
    shown:Rc<Cell<bool>>,
}
fn corner([x,y,w,h]:Rect,px:i32,py:i32)->(i32,i32){
    let edge=|n,d| if n<26{-1}else if n>=d-26{1}else{0};
    match (edge(px-x,w),edge(py-y,h)){(0,_)|(_,0)=>(0,0),pair=>pair}
}
impl Widget{
    pub fn new(app:&Application,tx:async_channel::Sender<Event>)->Self{
        let area=DrawingArea::new();
        let window=ApplicationWindow::builder().application(app).title("Anki Streak Widget").child(&area).decorated(false).build();
        window.add_css_class("streak-layer");
        window.init_layer_shell();
        window.set_namespace(Some("anki-streak"));
        window.set_layer(Layer::Bottom);
        window.set_keyboard_mode(KeyboardMode::None);
        window.set_exclusive_zone(0);
        window.set_default_size(1,1);
        for edge in [Edge::Left,Edge::Right,Edge::Top,Edge::Bottom]{window.set_anchor(edge,true)}
        let widget=Self{window,area,data:Default::default(),drag:Default::default(),bounds:Default::default(),hover:Default::default(),shown:Default::default()};
        let this=widget.clone();
        widget.area.set_draw_func(move|_,cr,w,h|{
            let data=this.data.borrow();
            let (p,study)=&*data;
            if this.drag.get().is_none(){
                let [cw,ch]=settings::size(p);
                let cw=cw.min(w-40);let ch=ch.min(h-40);
                let offset=|i:usize,space:i32|20+(p["position"][i].as_f64().unwrap_or_default().clamp(0.,1.)*space as f64).round() as i32;
                this.bounds.set([offset(0,w-40-cw),offset(1,h-40-ch),cw,ch]);
            }
            let [x,y,cw,ch]=this.bounds.get();
            if cw<=0 || ch<=0{return}
            if let Some(surface)=this.window.surface(){
                let region=if this.drag.get().is_some(){
                    cairo::Region::create_rectangle(&cairo::RectangleInt::new(0,0,w,h))
                }else{
                    cairo::Region::create_rectangle(&cairo::RectangleInt::new(x,y,cw,ch))
                };
                surface.set_input_region(Some(&region));
            }
            let _=cr.save();
            cr.translate(x as f64,y as f64);
            card::draw(cr,cw as f64,ch as f64,p,study);
            if this.hover.get()&&p["positionLocked"]!=true{
                for x in [13,cw-13]{for y in [13,ch-13]{
                    cr.arc(x as f64,y as f64,6.,0.,std::f64::consts::TAU);
                    cr.set_source_rgb(1.,1.,1.);let _=cr.fill_preserve();
                    cr.set_source_rgb(0.06,0.41,0.33);cr.set_line_width(2.);let _=cr.stroke();
                }}
            }
            let _=cr.restore();
        });
        let hover=EventControllerMotion::new();
        let this=widget.clone();
        hover.connect_motion(move|_,x,y|{
            if !this.hover.replace(true){this.area.queue_draw()}
            let cursor=if this.data.borrow().0["positionLocked"]==true{"pointer"}else{
                match corner(this.bounds.get(),x as i32,y as i32){(0,_)=>"grab",(a,b) if a==b=>"nwse-resize",_=>"nesw-resize"}
            };
            this.area.set_cursor_from_name(Some(cursor));
        });
        let this=widget.clone();
        hover.connect_leave(move|_|{this.hover.set(false);this.area.queue_draw()});
        widget.area.add_controller(hover);
        let drag=GestureDrag::new();
        let this=widget.clone();
        drag.connect_drag_begin(move|_,x,y|{
            let r=this.bounds.get();
            let (a,b)=corner(r,x as i32,y as i32);
            this.drag.set(Some((r,a,b)));
        });
        let this=widget.clone();
        drag.connect_drag_update(move|_,dx,dy|{
            if this.data.borrow().0["positionLocked"]==true{return}
            let Some(([x,y,w,h],a,b))=this.drag.get() else{return};
            let axis=|pos:i32,len:i32,delta:f64,side:i32,max:i32,min:i32|{
                let d=delta.round() as i32;
                if side==0{
                    let end=max-len;
                    let p=pos+d;
                    (if p<=36{20}else if p>=end-16{end}else{p},len)
                }else if side<0{
                    let n=(len-d).max(min).min(pos+len-20);(pos+len-n,n)
                }else{(pos,(len+d).max(min).min(max-pos))}
            };
            let (x,w)=axis(x,w,dx,a,this.area.width()-20,304);
            let (y,h)=axis(y,h,dy,b,this.area.height()-20,if this.data.borrow().0["tall"]==true{180}else{132});
            this.bounds.set([x,y,w,h]);this.area.queue_draw();
        });
        let this=widget.clone();
        drag.connect_drag_end(move|_,dx,dy|{
            let Some((old,_,_))=this.drag.take() else{return};
            let [x,y,w,h]=this.bounds.get();
            if dx.abs().max(dy.abs())<4.{let _=tx.try_send(Event::Show);}
            else if old!=this.bounds.get(){
                let ratio=|n:i32,total:i32|((n-20) as f64/total.max(1) as f64).clamp(0.,1.);
                let pos=json!([ratio(x,this.area.width()-40-w),ratio(y,this.area.height()-40-h)]);
                let _=tx.try_send(Event::Move(pos,json!([w,h])));
            }
            this.area.queue_draw();
        });
        widget.area.add_controller(drag);
        widget
    }
    pub fn update(&self,p:&Value,study:&Value){
        self.data.replace((p.clone(),study.clone()));
        let pinned=p["pinned"]==true;
        if pinned && !self.shown.replace(true){
            self.window.present();
        } else if !pinned && self.shown.replace(false){
            self.window.set_visible(false);
        }
        self.area.queue_draw();
    }
}
