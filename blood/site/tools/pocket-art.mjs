// Original low-resolution artwork for Pocket. Run with Node 22+.
// Each sprite is drawn on its final pixel grid. The browser only scales it.
import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

function u32(number) {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(number)
  return b
}

function chunk(tag, bytes) {
  const body = Buffer.concat([Buffer.from(tag), bytes])
  return Buffer.concat([u32(bytes.length), body, u32(crc32(body))])
}

let width, height, rows, seed
function page(w, h) {
  width = w
  height = h
  rows = Buffer.alloc((w * 4 + 1) * h)
  seed = 72459
}

function save(name) {
  const file = Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]),
    chunk('IHDR',Buffer.concat([u32(width),u32(height),Buffer.from([8,6,0,0,0])])),
    chunk('tEXt',Buffer.from('impeccable:prompt\0Original pixel artwork for Anki Streak. Source: blood/site/tools/pocket-art.mjs')),
    chunk('IDAT',deflateSync(rows,{ level: 9 })),
    chunk('IEND',Buffer.alloc(0)),
  ])
  writeFileSync(new URL('../public/pocket/' + name + '.png', import.meta.url),file)
}

// Palette swap for the star key. Window and flower lights stay warm.
const midnight = new Map()
function palette(day,night) {
  const dusk=night.split(' ')
  day.split(' ').forEach((color,index)=>midnight.set(parseInt(color,16),parseInt(dusk[index],16)))
}
palette('fffccc','fff5ad')
palette('d2f477 a5eb5e 302547','90e8bb 6acaba 302547')
palette('fff5ef ffe0ef e3cdf5 c0a9eb','756cbc 6a5aaf 6059a4 514694')
palette('813c84 b04a8d e6639a ff81ab ffb0be ffd3d5 fff3d8','342465 533275 70428a 9558bb b378ce f294df ffe9dc')
palette('43325f 365685 318680 44b679 85d754 b4ed64 eef993','1a224b 233165 25518b 347196 459ca2 66c6ad 90e8bb')
palette('49285a 793962 ad576a df816e 399a81 58bb6a 39777c 384263 86d75e','201940 39205a 532866 814881 284878 335e81 282960 2a2356 31839b')
palette('fffbea fac8dd ff5d83 a53873 ffda46 28715b 389953','ffeaa5 ffcd89 ed8ebd 703888 ffec90 153963 276987')
palette('6c4a8f fff9e2 e0939e c65175 ff8262 fbc979 564586 5d7ca6 424175 ffeead','302357 a7a5ed 7a68ae 692579 a83c8f d39bd8 302453 ffee99 ffff99 fffdc6')
palette('634b94 8761a4 ba80a3 764c8e 308088 79d364 bef15d 9f5068','362965 473b8e 655dae 312865 264777 348991 64c8c0 3e2764')

function scenery(name) {
  save(name)
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const offset=(width*4+1)*y+x*4+1
    const color=rows.readUInt32BE(offset)
    if(color && !midnight.has(color>>>8)) throw new Error("Missing night color: " + color.toString(16))
    if(color) rows.writeUInt32BE(midnight.get(color>>>8)*256+255,offset)
  }
  save(name+'-night')
}

function rand(max) {
  seed = (1664525 * seed + 1013904223) >>> 0
  return Math.floor(max * seed / 4294967296)
}

function dot(x, y, color) {
  if (x >= 0 && x < width && y >= 0 && y < height && color)
    rows.writeUInt32BE(parseInt(color + 'ff',16), (width * 4 + 1) * y + x * 4 + 1)
}

function rect(x,y,w,h,color) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) dot(x+i,y+j,color)
}

function oval(x,y,rx,ry,c) {
  for (let j=-ry; j<=ry; j++) {
    const n = Math.round(rx * Math.sqrt(1 - (j / (ry + 0.3)) ** 2))
    rect(x-n,y+j,2*n+1,1,c)
  }
}

function pattern(x,y,palette,drawing) {
  drawing.trim().split('\n').forEach((line,j) => {
    Array.from(line.trim()).forEach((key,i) => dot(x+i,y+j,palette[key]))
  })
}

// Title. Square counters, clipped corners and a one-pixel highlight.
const letters = {
  A: '..#####../.#######./#########/###...###/###...###/###...###/#########/#########/###...###/###...###/###...###',
  n: '###.###./########/########/###..###/###..###/###..###/###..###/###..###',
  k: '###...../###...../###...../###..###/###..###/###.###./######../#######./#######./###.####/###..###',
  i: '###/###/.../###/###/###/###/###/###/###/###',
  S: '.#######./#########/#########/###....../########./.#######./.########/......###/#########/#########/.#######.',
  t: '.###.../.###.../.###.../#######/#######/.###.../.###.../.###.../.###.##/.######/..####.',
  r: '###.###/#######/#######/###..../###..../###..../###..../###....',
  e: '.######./########/###..###/########/########/###...../########/.######.',
  a: '#######./########/.....###/.#######/########/###..###/########/.###.###',
}
let cursor = 1
const ink = []
for (const letter of 'Anki Streak') {
  if (letter === ' ') { cursor += 4; continue }
  const lines = letters[letter].split('/')
  lines.forEach((line,j) => Array.from(line).forEach((c,i) => {
    if (c === '#') ink.push([cursor+i,12-lines.length+j,j === 0 || lines[j-1][i] !== '#',j === lines.length-1 || lines[j+1][i] !== '#'])
  }))
  cursor += lines[0].length + 1
}
page(cursor,16)
for (const [x,y] of ink) rect(x-1,y-1,3,6,'302451')
for (const [x,y] of ink) rect(x,y,1,4,x < 35 ? 'c15634' : '6757aa')
for (const [x,y] of ink) rect(x,y,1,3,x < 35 ? 'ed823a' : '9484dc')
for (const [x,y,lit,shade] of ink) {
  const colors = x < 35 ? ['fff6a2','ffe568','ffc542','ffa239'] : ['ffffff','fffdf3','fff5f5','e5daf7']
  dot(x,y,colors[lit ? 0 : shade ? 3 : y < 8 ? 1 : 2])
}
save('title')

const tip = { k:'3a2757',g:'f29b49',a:'ffdc53',w:'fffbbc',s:'fff9f9' }
page(13,15)
pattern(0,0,tip,`
......k......
.....kwk.....
.....kwk.....
....kwwak....
....kwwak....
..kkwwaaakk..
kkwwwaaaaagkk
kwwwaaaaaaggk
.kkkaaaaggkk.
....kaaagk...
....kaagk....
.....kagk....
.....kgk.....
......k......
`)
save('spark')

// The orchard courier. The two expressions share the same goggles, scarf and paws.
const cat = { k:'352047',b:'7e4042',r:'c65636',o:'ff9140',y:'ffba54',p:'ffb6a3',t:'fff1d2',w:'fffdf4',d:'3d4993',a:'5080e5',s:'6bcded',h:'ef5769' }
for (const happy of [false,true]) {
  page(41,32)
  pattern(0,0,cat,`
  ...........kk..............kk...........
  ..........kyokk..........kkoyk..........
  ..........kyoyyk..kkkkkkkyyyok..........
  .........kyoppyokkyyyyoyyoopyyk.........
  .........kyopppyyyooryyooopppok.........
  .........kyoobkkkkoorryokkkkbyok.........
  .........kyokkwwskkkkkkkswwkkok.........
  .........kkkdwwssakdddkasswwdkkk........
  ........kookdwsaaakbbbkassawdkyok.......
  ........kookdsaaadkrrrkdsssadkyok.......
  ........koookdddkkyyyyokkdddkyoook......
  ........koorykkkyyyyyyyyykkkoorrok......
  ........korryyyoyyyyyyyyyyyyoorrrok.....
  .......kyoyyyyyyyyyyyyyyyyyyyoyoyok.....
  .......kyoyyyyyyyyyyytyyyyyyyyyyyok.....
  .......koroyyyyyyyytttttyyyyyyyrook.....
  .......koorryyyyytttttttttyyyyyrrok.....
  .......koyyyyyyttttttbttttttyyyyyok.....
  .......koyyyttttttttbkbtwtttttyyyok.....
  ........koyttttttttttttttttttttyok......
  ........krotyttttttttttttttttttork......
  ...kkkk...krottyttttttttttttttork.......
  ..ksssakk..kkrottyttttttttttorkk........
  .kaaaasaakkkdkkkkkkkkkkkkkkkkddk........
  ..kdddaassaadsaaasssssssssaadddk........
  ....kkkddaaaddddaaaaaaaaaddddkk.........
  ......kaaddkkoookkkkkkkkkkoookk.........
  .....kadddkowwwtoktwwtttoktwwwok........
  ....kddkk.kwwwwwtotwwwwwotwwwwwk........
  ....kk....kwtwtwtotwwwwwotwtwtwk........
  ..........kttttttotwwwwwottttttk........
  ...........kkkkkkk.......kkkkkk.........
  `)
  for (const x of [14,26]) {
    if (happy) {
      rect(x-1,14,4,1,cat.k)
      rect(x-2,15,2,1,cat.k)
      rect(x+1,15,2,1,cat.k)
    } else {
      rect(x,13,2,4,cat.k)
      dot(x,13,cat.w)
    }
    rect(x < 20 ? x-4 : x+2,17,3,1,cat.h)
  }
  if (happy) pattern(19,18,cat,'kkkkk/khhhk/.kkk.'.split('/').join('\n'))
  save(happy ? 'courier-smile' : 'courier')
}

// Sky banks: flat bottom, varied heights and a thin band of reflected pink light.
page(156,66)
for (const [x,y,rx,ry] of [[15,33,30,27],[45,39,26,23],[66,51,13,11],[83,45,19,17],[105,51,12,10],[124,56,9,5]]) {
  for (const [phase,color] of ['c0a9eb','e3cdf5','ffe0ef','fff5ef'].entries()) {
    oval(x-phase,y-phase*2+4,rx,ry,color)
    rect(x-rx-phase,y-phase*2+4,rx*2,60-y,color)
  }
}
rect(0,56,146,4,'fff5ef')
rect(0,60,130,3,'ffe0ef')
rect(0,63,109,3,'e3cdf5')
rect(138,58,18,2,'fff5ef')
rect(96,44,31,2,'fff5ef')
rect(103,42,18,2,'fff5ef')
scenery('cloud')

// A blossom canopy is made from overlapping five-petal clumps.
const petal = ['813c84','b04a8d','e6639a','ff81ab','ffb0be','ffd3d5','fff3d8']
function blooms(x,y,r,shade) {
  const shape = [[-0.58,0.07],[0.12,0.27],[0.54,0.09],[0.42,-0.23],[0,-0.4],[-0.4,-0.22]]
  for (const [ox,oy] of shape) {
    const cx = x + Math.round(ox * r)
    const cy = y + Math.round(oy * r)
    const s = Math.round(r * 0.48)
    oval(cx,cy,s+1,s,petal[shade])
    oval(cx,cy-1,s,s,petal[shade+1])
    oval(cx-1,cy-2,s-1,s-1,petal[shade+2])
    for (let j=0; j<r; j++) {
      const px = cx + rand(2*s)-s
      const py = cy + rand(2*s)-s
      rect(px,py,rand(3)+1,1,petal[shade+rand(4)])
    }
  }
}

function tree() {
  const bark = ['49285a','793962','ad576a','df816e']
  for (const [x,y,r] of [[11,32,28],[31,51,28],[63,43,19],[15,66,21],[59,56,11]]) blooms(x,y,r,0)
  for (let i=0; i<92; i++) {
    const x = Math.round(13 + 4*Math.sin(i/15)+Math.max(0,i-73)/3)
    const y = 116-i
    rect(x-10,y,19,1,bark[0])
    rect(x-5,y,11,1,bark[1])
    rect(x+2,y,4,1,bark[2])
    if (i%24 > 15) rect(x+5,y,2,1,bark[3])
    if (i<32) {
      const px = Math.round(18 + i*1.35)
      const py = 86-i+Math.round(3*Math.sin(i/6))
      rect(px,py,5,7-Math.floor(i/7),bark[0])
      rect(px,py,4,3,bark[1])
      rect(px,py,3,1,bark[3])
      if (i > 15) rect(39+Math.round((i-15)*0.45),py-4,4,5,bark[1])
    }
    if (i<25) {
      rect(17+i,78-i*2,5,3,bark[1])
      rect(21+i,78-i*2,2,3,bark[2])
    }
  }
  for (const [x,y,r,v] of [
    [48,42,22,1],[72,45,13,2],[36,23,26,2],[13,22,23,3],[54,29,16,3],
    [6,54,24,1],[28,49,21,2],[43,55,11,2],[6,42,19,3],[27,38,12,3],
    [62,17,7,3],[76,37,8,3],[83,45,5,2],[51,51,7,3],[18,57,9,2],
  ]) blooms(x,y,r,v)
  for (let j=0; j<90; j++) {
    const x=rand(79), y=rand(49)+13
    if(rows[(width*4+1)*y+x*4+4] && rand(3)>0) {
      rect(x-1,y,3,1,petal[5])
      rect(x,y-1,1,3,petal[5])
      dot(x,y,'fffccc')
    }
  }
}
const leaves = ['43325f','365685','318680','44b679','85d754','b4ed64','eef993']
function bush(x,y,r,v) {
  for (let i = 0; i < r; i++) {
    const dx = rand(2*r)-r
    const cy = y - Math.round(Math.sqrt(r*r-dx*dx)*0.62)
    const radius = 3+rand(3)
    oval(x+dx,cy,radius,radius,leaves[v])
    oval(x+dx,cy-2,radius,radius-1,leaves[v+1])
    for (let k=0;k<5;k++) rect(x+dx+rand(7)-4,cy-rand(6),2,1,leaves[v+rand(3)])
  }
  oval(x,y,r+3,Math.floor(r*0.45),leaves[v])
}
const petals = {w:'fffbea',s:'fac8dd',h:'ff5d83',d:'a53873',t:'ffda46',g:'28715b',b:'389953'}
function flower(x,y,pink) {
  pattern(x,y,petals,pink ? `
  ..hh..
  .hssh.
  hhtthh
  .dthd.
  ..dd..
  .ggbg.
  ..gbbg
  ...g..` : `
  ..ww..
  .swws.
  wwttww
  .stws.
  ..ss..
  .ggbg.
  ..gbbg
  ...g..`)
}

page(126,127)
tree()
for (const [x,y,r,v] of [[10,110,24,1],[47,110,21,1],[64,117,13,2],[20,120,21,2],[94,122,10,2],[110,126,6,2]]) bush(x,y,r,v)
for (let i=0; i<19; i++) flower(rand(62),104+rand(18),rand(3)>0)
scenery('cherry')

page(420,76)
for(let x=0;x<width;x++) {
  const crease=Math.round(Math.abs(x-width/2)/27)
  const y=15-crease+Math.round(1.7*Math.sin(x/22))
  rect(x,y,1,55,'86d75e')
  rect(x,y,1,2+rand(3),'d2f477')
  rect(x,y+3+rand(3),1,2,'a5eb5e')
  rect(x,60-crease,1,16+crease,'399a81')
  rect(x,56-crease-rand(4),1,4+rand(7),'58bb6a')
  if (rand(3)>0) rect(x,y-rand(4),1,4,'d2f477')
  for (let j=0;j<4;j++) {
    const sy = y+6+rand(36)
    const c = leaves[rand(3)+3]
    rect(x,sy,1+rand(4),1,c)
    if (rand(4)===1) { dot(x+1,sy-1,c); dot(x+3,sy-2,c) }
  }
}
for (const a of [4,37,78,101,135,281,308,332,383,409]) {
  for (let j=0; j<9; j++) flower(a+rand(19)-7,17+rand(30),rand(2)>0)
}
for (let x=0; x<width; x+=9) {
  const y=65+Math.round(3*Math.sin(x/44))
  oval(x,y,9+rand(7),6+rand(4),'39777c')
  oval(x,y+6,10+rand(8),7+rand(4),'384263')
  oval(x,y+11,12+rand(5),6+rand(5),'302547')
}
rect(0,74,width,2,'302547')
scenery('meadow')

// The two islands in the distance share a base and distinct roof silhouettes.
const mill = {p:'6c4a8f',w:'fff9e2',s:'e0939e',r:'c65175',o:'ff8262',t:'fbc979',k:'564586',b:'5d7ca6',d:'424175',f:'ffeead'}
for (const tower of [true,false]) {
  page(81,85)
  for(let i=0; i<44; i++) {
    const x=11+rand(54)
    const h=12+rand(17)-Math.floor(Math.abs(38-x)/2)
    rect(x,50,5,h,'634b94')
    rect(x,50,3,h-2,'8761a4')
    rect(x,50,2,h-5,'ba80a3')
  }
  oval(39,51,34,8,'764c8e')
  oval(39,49,36,7,'308088')
  oval(39,47,37,5,'79d364')
  oval(39,46,36,4,'bef15d')
  for(let j=0;j<25;j++) {
    const x=rand(59)+10
    rect(x,50,2,rand(7),leaves[rand(2)+2])
    rect(x+1,53,1,rand(11),leaves[rand(2)+2])
  }
  for (const x of [19,58,65]) {
    const y = 37-rand(9)
    rect(x,y,2,46-y,'9f5068')
    blooms(x,y,6+rand(4),2)
  }
  if(tower) {
    for(let i=0;i<22;i++) {
      const w=10-Math.floor(i/6)
      rect(39-w,46-i,2*w,1,mill.p)
      rect(40-w,46-i,2*w-3,1,mill.s)
      rect(40-w,46-i,w+1,1,mill.w)
    }
    rect(36,40,5,7,mill.p)
    rect(36,33,3,4,mill.b)
    rect(31,35,3,3,mill.b)
    for(let i=0;i<13;i++) {
      const w = i+1
      rect(39-w,15+i,2*w,1,mill.p)
      rect(40-w,15+i,2*w-2,1,mill.r)
      rect(40-w,15+i,w,1,mill.o)
    }
    for (let i=1;i<=21;i++) for (let dir of [-1,1]) {
      const x = Math.round(i*0.85)*dir
      const y = Math.round(i*0.56)*dir
      const c = i>8 && i%5 !== 0 ? mill.w : mill.t
      rect(39+x,26+y,2,2,mill.p)
      rect(39-y,26+x,2,2,mill.p)
      if(i>7) {
        rect(39+x,26+y-dir*2,4,3,c)
        rect(39-y+dir*2,26+x,3,4,c)
      }
    }
    oval(39,26,3,3,mill.p)
    oval(39,26,2,2,mill.t)
  } else {
    for (const [x,y] of [[21,34],[43,36],[28,30]]) {
      rect(x,y,15,12,mill.p)
      rect(x+1,y,10,11,mill.w)
      rect(x+11,y,3,11,mill.s)
      rect(x+4,y+6,4,6,mill.b)
      rect(x+9,y-7,3,7,mill.r)
      for(let j=0;j<8;j++) {
        rect(x+5-j,y+j-7,8+2*j,2,mill.p)
        rect(x+6-j,y+j-7,6+2*j,1,mill.o)
        rect(x+6,y+j-7,6+j,1,mill.r)
      }
    }
    rect(35,12,1,11,mill.b)
    rect(36,12,7,4,mill.r)
    rect(42,14,4,3,mill.o)
    rect(38,13,2,2,mill.f)
  }
  bush(16,46,6,2)
  bush(57,47,6,2)
  scenery(tower?'windmill':'village')
}

// Two transparent repeating layers, at different depths.
page(264,180)
for (let i=0;i<120;i++) {
  const x = rand(width), y = rand(height)
  const c = rand(2) ? 'ffedf9' : 'fffeea'
  if (i%10===0) {
    rect(x-2,y,5,1,c)
    rect(x,y-2,1,5,c)
  } else dot(x,y,c)
}
save('stars')
page(260,240)
for (let i=0;i<15;i++) {
  const x = rand(width), y = rand(height)
  pattern(x,y,{p:petal[3],w:petal[5],r:petal[4]},
    i%2 ? '.wwr\nwrrp\nrpp.' : 'wr..\nwrr.\n.rrp\n..pp')
}
save('petals')

// A cluster at each end of the rocky floor, with faceted crystals and toadstools.
page(156,54)
const stone = ['604b8a','865aa1','c974a2','fa98ba','ffdbb0','fff3dc']
for (const [x,tilt,h] of [[4,-6,32],[17,0,49],[29,7,30],[48,-4,18],[101,3,11]]) {
  const size=Math.ceil(h/7)
  for(let i=0;i<h;i++) {
    const n=Math.min(size,Math.floor((h-i)*.54))
    const dx=x+Math.round(i/h*tilt)
    const y=49-i
    rect(dx-n-1,y,2*n+3,1,stone[0])
    rect(dx-n,y,2*n+1,1,stone[1])
    rect(dx,y,n+1,1,stone[2])
    if (i>h-size*2) rect(dx-n,y,Math.ceil(n*1.35),1,stone[3])
    dot(dx+1,y,stone[3])
    dot(dx+n,y,stone[4])
  }
}
for (const [x,y,r] of [[62,32,8],[77,39,5],[124,41,4],[33,27,6]]) {
  rect(x-2,y+2,5,13,'ffdcbb')
  rect(x-2,y+2,2,13,'da7e90')
  oval(x,y+1,r,Math.ceil(r*.4),'f8998e')
  oval(x,y,r-1,Math.ceil(r*.62),'dd4880')
  rect(x-r+1,y-1,r*2-1,3,'ff7282')
  rect(x-r+3,y-2,2,2,'ffffd8')
  rect(x+1,y-1,2,2,'ffffd8')
  dot(x-1,y+1,'fff4ee')
}
for(let x=0;x<154;x+=5) {
  const y=42+Math.round(x/17)+rand(3)
  oval(x,y,rand(6)+4,4,stone[0])
  oval(x,y+2,7,4,stone[1])
  oval(x,y+6,10,5,stone[2])
  oval(x,y+12,12,6,stone[3])
  for(let i=0;i<4;i++) dot(x+rand(5),y+rand(5),stone[3])
}
save('gems')

// Handheld. The wide deck is 320×126, the upright deck is 168×177.
// Shoulder keys and the visible lower casing sit outside that face.
const shell = {
  outline: '342248', joint: '674968', bottom: '986876', shade: 'bc8791',
  join: 'd79793', inset: 'eab3a4', rose: 'f5cab6', warm: 'ffdfc5',
  edge: 'ffeed5', face: 'fff2dc', ivory: 'fff8e9', white: 'fffff8'
}
function slab(x,y,w,h,radius,c) {
  for (let dy=0;dy<h;dy++) {
    const distance=Math.min(dy,h-1-dy)
    const r=Array.isArray(radius) ? radius[dy<h/2 ? 0 : 1] : radius
    const cut=distance>=r ? 0 : Math.round(r-Math.sqrt(r*r-(r-distance-.5)**2))
    rect(x+cut,y+dy,w-2*cut,1,c)
  }
}
function screw(x,y) {
  pattern(x,y, {
    k:'916775',s:'bb9094',t:'efd1bc',w:shell.white,h:'fff2d6'
  }, `
  ..kkk..
  .ksstk.
  ksthkts
  kthkths
  sthtths
  .stthw.
  ..sww..`)
}
function grille(cx,cy,count) {
  for (let i=0;i<count;i++) {
    const x=cx+4*i-(2*count-1)
    const d=Math.min(i,count-1-i)
    const h=7+2*d
    slab(x,cy-h/2+.5,3,h+2,1,shell.white)
    slab(x,cy-h/2+.5,3,h+1,1,shell.inset)
    rect(x,cy-h/2+.5,2,h,'6d5168')
    rect(x,cy-h/2+.5,2,h-2,'372744')
    rect(x+1,cy-h/2+2.5,1,h-4,'493758')
  }
}
function grip(x,y,w) {
  slab(x,y,w,12,5,shell.outline)
  slab(x+2,y+1,w-4,9,4,'a99bc7')
  slab(x+3,y+2,w-6,9,3,'5c527b')
  rect(x+6,y+1,6,1,'dad0ed')
  for(let i=8;i<w-7;i+=3) rect(x+i,y+2,1,2,'433861')
}
function stripes(x,y) {
  for (const [i,c] of ['dd4554','ff9e43','65c1b3','7972b2'].entries()) {
    for(let j=0;j<4;j++) {
      const px=x+i*5+Math.round((3-j)*.6)
      rect(px,y+j+1,4,1,shell.white)
      rect(px,y+j,4,1,c)
    }
  }
}

for (const [name,w,h] of [['wide',320,126],['tall',168,177],['short',168,168]]) {
  const wide=w===320
  const shoulder=wide?4:3
  const depth=wide?6:4
  const top=wide?26:15
  const bottom=wide?26:23
  page(w,h+shoulder+depth)
  const gripWidth=wide?53:38
  const overhang=wide?20:12
  grip(overhang,0,gripWidth)
  grip(w-overhang-gripWidth,0,gripWidth)
  const frame=(inset,offset,tone) => {
    const corners=[top-inset,bottom-inset]
    slab(inset,shoulder+inset+offset,w-2*inset,h-2*inset,corners,shell[tone])
  }
  frame(0,depth,'outline')
  frame(0,0,'outline')
  frame(1,depth-1,'bottom')
  frame(2,depth-1,'shade')
  frame(3,depth-1,'join')
  frame(1,depth-3,'joint')
  frame(1,0,'bottom')
  frame(2,0,'inset')
  frame(2,-1,'ivory')
  frame(2,1,'shade')
  frame(2,0,'rose')
  frame(3,0,'warm')
  frame(4,0,'edge')
  frame(5,0,'face')
  // Reflected light along the left edge, stepped hand grips and bottom seam.
  slab(2,shoulder+2,w-7,h-8,[top-2,bottom-5],shell.white)
  slab(4,shoulder+4,w-10,h-11,[top-4,bottom-6],shell.ivory)
  slab(6,shoulder+6,w-12,h-11,[top-6,bottom-6],shell.face)
  const seam=shoulder+h
  for (const side of [0,1]) {
    const edge=x=>side?w-1-x:x
    for(let j=0;j<3;j++) {
      const y=seam-bottom-11+j*4
      rect(side?w-6:2,y,4,1,shell.rose)
      rect(side?w-6:2,y+1,4,1,shell.shade)
      rect(side?w-6:2,y+2,4,1,shell.white)
    }
    for (let i=0;i<11;i++) {
      const x=edge(bottom+1+2*i)
      dot(x,seam-4,shell.rose)
      dot(x,seam+depth-2,shell.inset)
    }
    if(wide) {
      screw(edge(17)-3,shoulder+12)
      grille(edge(35),shoulder+109,6)
    } else {
      screw(edge(8)-3,shoulder+103)
    }
  }
  if(wide) {
    stripes(w-51,shoulder+13)
    for(let i=0;i<3;i++) {
      rect(31+i*5,shoulder+15,3,1,shell.rose)
      rect(31+i*5,shoulder+16,3,1,shell.white)
    }
  } else {
    grille(84,shoulder+(h===177?126:121),6)
    stripes(74,shoulder+(h===177?109:106))
  }
  save('shell-'+name)
}

// Bezel plates. The real widget occupies the clear 162×70 or 142×62 well.
// The green status lamp and the two small retaining clips belong to the rim.
for(const [name,w,h,pad,screen] of [['wide',184,106,11,70],['tall',158,99,8,62]]) {
  page(w,h)
  slab(0,0,w,h,13,shell.white)
  slab(0,0,w,h-1,13,shell.inset)
  slab(0,0,w,h-3,13,shell.shade)
  slab(1,1,w-2,h-3,12,'281d40')
  slab(2,2,w-4,h-6,11,'706a8a')
  slab(2,4,w-4,h-8,11,'4a435f')
  slab(3,5,w-6,h-9,10,'37304c')
  slab(4,8,w-8,h-12,9,'302a47')
  rect(13,2,Math.floor(w*.38),1,'a094b2')
  rect(w-38,2,20,1,'a094b2')
  rect(14,h-3,w-28,1,'433b5c')
  rect(14,h-4,w-28,1,'29223e')
  for (const x of [3,w-5]) {
    rect(x,33,2,5,'49425e')
    rect(x,40,2,2,'49425e')
  }
  slab(pad-2,16,w-2*pad+4,screen+5,9,'726982')
  slab(pad-2,15,w-2*pad+4,screen+5,9,'1e192c')
  slab(pad-1,17,w-2*pad+2,screen+3,8,'131422')
  const lamp={k:'251f38',b:'264963',l:'3aa885',t:'83ffaf',w:'f6ffdf'}
  pattern(pad-1,7,lamp,`
  ..kkk..
  .kbblk.
  kbwttlb
  kbtttlb
  kbtttlb
  .blllb.
  ..bbb..`)
  save('bezel-'+name)
}

// Control sheets use one pixel grid for both orientations. The directional
// rocker has a neutral pose, four highlighted arms and four depressed arms.
function socket(cx,cy,r) {
  oval(cx,cy+1,r,r-1,shell.white)
  oval(cx,cy-1,r,r-1,'d9aaa6')
  oval(cx,cy,r-1,r-1,'976d84')
  oval(cx,cy+1,r-1,r-2,'c69395')
  oval(cx,cy+2,r-2,r-3,'e9b9ae')
  oval(cx,cy+2,r-3,r-4,'f7d8bd')
}
const compass=[[0,-1],[1,0],[0,1],[-1,0]]
page(55*9,55)
for (let frame=0;frame<9;frame++) {
  const x=frame*55+27
  const arm=(frame-1)%4
  const press=frame>4
  socket(x,27,27)
  const [dx,dy]=press?compass[arm]:[0,0]
  // Tilt the active end down into its socket, lifting the opposite end.
  function cross(m,y,color,tilt) {
    for(let i=-22+m;i<=22-m;i++) for(let j=-22+m;j<=22-m;j++) {
      const u=Math.max(Math.abs(i),Math.abs(j))
      const v=Math.min(Math.abs(i),Math.abs(j))
      if (v>7-m || u+v>27-2*m) continue
      const t=tilt?Math.round((i*dx+j*dy)/11):0
      dot(x+i,y+j+t,color)
      if (tilt && dy>0) dot(x+i,y+j+t+1,color)
    }
  }
  cross(0,29,'302040',false)
  cross(0,28,'1e1733',false)
  cross(0,27,'504567',true)
  cross(0,25,'1c1832',true)
  cross(1,25,'9a93b4',true)
  cross(1,26,'3a3350',true)
  cross(2,25,'5a526d',true)
  cross(2,26,'4a4364',true)
  for(const [index,[a,b]] of compass.entries()) {
    const active=index===arm
    const down=active&&press
    const y=25+Math.round(1.5*(a*dx+b*dy))
    // Cut marks cast a thin occlusion line under each arrow.
    for(let i=0;i<5;i++) {
      const n=18-i
      for(let j=-i;j<=i;j++) {
        const px=x+n*a+j*b
        const py=y+n*b-j*a
        dot(px,py+1,'312845')
      }
    }
    for(let i=0;i<5;i++) {
      const n=18-i
      for(let j=-i;j<=i;j++) {
        const color=active?(down?'ffb238':'ffe86f'):(i===4?'afa5ca':'e5dcff')
        dot(x+n*a+j*b,y+n*b-j*a,color)
      }
    }
  }
  oval(x,26,6,6,'675d84')
  oval(x,25,6,6,'30283f')
  oval(x,26,5,5,'403953')
  oval(x+1,27,4,4,'554c70')
  rect(x-1,31,3,1,'7f759b')
}
save('rocker')

// The A legend stays live text over a uniform ruby face, even when held.
// The three keycap positions in each row are raised, highlighted and down.
page(41*3,41)
for (let frame=0;frame<3;frame++) {
  const x=41*frame+20
  const y=frame===2?20:17
  socket(x,20,20)
  oval(x,21,17,17,'4e2543')
  oval(x,21,16,16,'7d163b')
  oval(x,20,15,16,'a31b39')
  oval(x,y,17,16,'5b1e3c')
  oval(x,y,16,15,'eb3143')
  oval(x,y-1,16,14,'ff7b71')
  oval(x,y,16,14,'ec2e43')
  oval(x,y+1,15,13,frame===2?'ae1638':frame===1?'ce273f':'c3213d')
  rect(x-5,y-14,11,1,'ffaaa2')
  rect(x-8,y-13,5,1,'ff8776')
  rect(x-11,y-12,5,2,'ffb6a1')
  rect(x-12,y-11,4,2,'ffd9ba')
  dot(x-10,y-11,'fffdea')
  rect(x-14,y-8,2,2,'ff9285')
  rect(x+10,y+11,2,1,'f64154')
  rect(x+6,y+12,4,1,'f64154')
  if(frame===1) rect(x-3,y-14,7,1,'fff1dd')
}
save('review-key')

page(27*3,27*2)
for(let night=0;night<2;night++) for(let frame=0;frame<3;frame++) {
  const x=27*frame+13
  const cy=27*night+13
  const y=cy+(frame===2?0:-2)
  socket(x,cy,13)
  oval(x,cy+1,11,11,'72435b')
  oval(x,cy+1,10,10,'cf6c39')
  oval(x,y,11,10,'8e493c')
  oval(x,y,10,9,'ffb733')
  oval(x,y-1,10,8,'fff7ae')
  oval(x,y,10,8,frame===2?'ffbc2f':frame===1?'fff27c':'ffdb56')
  rect(x-6,y-7,4,1,'fff7ba')
  rect(x-7,y-6,3,1,'ffffd8')
  rect(x+1,y+7,4,1,'ffcc48')
  pattern(x-6,y-6,{s:night?'532779':'853d1d'},`
  ......s......
  .....sss.....
  .....sss.....
  ....sssss....
  sssssssssssss
  .sssssssssss.
  ..sssssssss..
  ...sssssss...
  ...sssssss...
  ..ssss.ssss..
  ..ss.....ss..
  ..s.......s..`)
}
save('star-key')

page(25*3,11)
for(let frame=0;frame<3;frame++) {
  const x=frame*25
  const y=frame===2?3:1
  slab(x,1,25,10,5,shell.white)
  slab(x,0,25,10,5,'d59e93')
  slab(x+1,1,23,9,4,'8b6177')
  slab(x+2,2,21,8,4,'312341')
  slab(x+2,y,21,7,4,'29213f')
  slab(x+3,y+1,19,5,3,'bfb4cf')
  slab(x+3,y+2,19,4,2,frame===1?'897da2':'655878')
  rect(x+7,y+1,8,1,'e0d1dc')
}
save('reset-key')
