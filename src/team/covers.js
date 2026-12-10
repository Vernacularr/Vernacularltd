// Article covers, drawn from the Vernacular Editorial Imagery system (the brand team's cover renderer,
// "Vernacular Editorial Imagery/components/bundle.js"), as a module for the Insights editor.
// coverSvg(spec) returns an SVG at 1200 x 675: one ground, one category colour and shape, one subject.
//   spec = { cat: 'brands'|'creators'|'agencies', comp: 'scene'|'object'|'spotlight'|'statement'|'chorus'|'measure'|'feed',
//            ground, illo, art, artBox, photo, pos, photos, lit, phrase, figure, caption, person, posts, label }
// The geometry below is the brand team's; only text escaping and the module wrapper are ours.
/* eslint-disable */
const xe = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
var C = { black:'#171715', white:'#FFFFFF', alabaster:'#F2EEE3', orange:'#F75115', yellow:'#FDC319', cyan:'#12D1EB', green:'#07A11B', purple:'#925CF8', blue:'#035BE0' };
var CAT = {
  brands:   { name:'Brands',   col:C.orange, shape:'step' },
  creators: { name:'Creators', col:C.purple, shape:'oval' },
  agencies: { name:'Agencies', col:C.cyan,   shape:'tile' }
};
var W = 1200, H = 675, M = 48, uid = 0;
var DISPLAY = "'KK-Topo','M PLUS Rounded 1c','Outfit',sans-serif", SANS = "'Outfit',system-ui,sans-serif";

/* the 16-piece pattern unit from the brand guidelines */
var U = [[15,16,4,5],[12,15,5,6],[7,8,4,5],[4,7,5,6],[14,16,3,4],[12,14,4,5],[11,12,1,2],[8,11,2,3],[6,8,3,4],[4,6,4,5],[3,4,1,2],[0,3,2,3],[10,12,0,1],[8,10,1,2],[2,4,0,1],[0,2,1,2]];
function patternDef(id, light, dark){
  var pw = 145, ph = 209, u = pw/16, v = ph/6, s = '';
  U.forEach(function(k,i){ s += '<rect x="'+(k[0]*u).toFixed(1)+'" y="'+(k[2]*v).toFixed(1)+'" width="'+((k[1]-k[0])*u).toFixed(1)+'" height="'+v.toFixed(1)+'" fill="'+(i%2?dark:light)+'"/>'; });
  return '<pattern id="'+id+'" width="'+pw+'" height="'+ph+'" patternUnits="userSpaceOnUse">'+s+'</pattern>';
}
function tone(ground){ return ground==='alabaster' ? ['rgba(23,23,21,.045)','rgba(23,23,21,.018)'] : ground==='colour' ? ['rgba(255,255,255,.09)','rgba(0,0,0,.035)'] : ['rgba(242,238,227,.045)','rgba(242,238,227,.016)']; }

/* the step: four pieces rising bottom-left to top-right (pieces 6-9 of the pattern unit) */
var STEP = [[.7667,0,.2333,.25],[.3667,.25,.40,.25],[.1667,.50,.20,.25],[0,.75,.1667,.25]];
function stepRects(x,y,w,h){ return STEP.map(function(p){ return [x+p[0]*w, y+p[1]*h, p[2]*w, p[3]*h]; }); }
function rects(list, fill, extra){ return list.map(function(r){ return '<rect x="'+r[0].toFixed(1)+'" y="'+r[1].toFixed(1)+'" width="'+r[2].toFixed(1)+'" height="'+r[3].toFixed(1)+'" fill="'+fill+'"'+(extra||'')+'/>'; }).join(''); }
function stepPath(x,y,w,h){ return stepRects(x,y,w,h).map(function(r){ return 'M'+r[0].toFixed(1)+' '+r[1].toFixed(1)+'h'+r[2].toFixed(1)+'v'+r[3].toFixed(1)+'h'+(-r[2]).toFixed(1)+'z'; }).join(''); }

/* small glyph of each category shape, for the corner tab and the shapes card */
function glyph(shape, x, y, s, fill){
  if(shape==='step') return rects(stepRects(x, y, s*0.94, s), fill);
  if(shape==='oval') return '<ellipse cx="'+(x+s*0.4)+'" cy="'+(y+s/2)+'" rx="'+(s*0.4)+'" ry="'+(s/2)+'" fill="'+fill+'"/>';
  var g = s*0.1, t = (s-g)/2;
  return rects([[x,y,t,t],[x+t+g,y,t,t],[x,y+t+g,t,t]], fill) + '<rect x="'+(x+t+g)+'" y="'+(y+t+g)+'" width="'+t+'" height="'+t+'" fill="none" stroke="'+fill+'" stroke-width="'+(s*0.06)+'"/>';
}
function tab(cat, ground, x, y){
  var c = CAT[cat], ink = ground==='alabaster' ? C.black : C.alabaster;
  return '<g>'+glyph(c.shape, x, y-34, 38, c.col)+'<text x="'+(x+54)+'" y="'+(y)+'" font-family="'+SANS+'" font-weight="600" font-size="36" fill="'+ink+'">'+c.name+'</text></g>';
}

/* ---------------- illustrations: bold black outline, light fills, one accent ---------------- */
var K = 'stroke="#171715" stroke-width="10" stroke-linejoin="round" stroke-linecap="round"';
var ILLO = {
  megaphone: function(a){ return ''+
    '<path d="M160 222 L178 318 Q182 334 198 331 L224 326 Q238 322 236 308 L222 232" fill="#fff" '+K+'/>'+
    '<rect x="58" y="160" width="62" height="86" rx="16" fill="#fff" '+K+'/>'+
    '<path d="M120 168 L300 92 L300 314 L120 238 Z" fill="'+a+'" '+K+'/>'+
    '<ellipse cx="300" cy="203" rx="30" ry="111" fill="#fff" '+K+'/>'+
    '<ellipse cx="300" cy="203" rx="10" ry="40" fill="'+C.black+'"/>'+
    '<path d="M352 122 L384 96 M362 203 L396 203 M352 284 L384 310" fill="none" '+K+'/>'+
    '<path d="M150 182 L150 224" fill="none" stroke="#171715" stroke-width="6" stroke-linecap="round" opacity=".35"/>'; },
  billboard: function(a){ return ''+
    '<path d="M60 372 L340 372" fill="none" '+K+'/>'+
    '<rect x="112" y="236" width="22" height="136" fill="#fff" '+K+'/>'+
    '<rect x="266" y="236" width="22" height="136" fill="#fff" '+K+'/>'+
    '<path d="M70 246 L330 246" fill="none" '+K+'/>'+
    '<rect x="40" y="58" width="320" height="178" rx="6" fill="#fff" '+K+'/>'+
    '<rect x="64" y="82" width="272" height="130" fill="'+a+'" stroke="#171715" stroke-width="6"/>'+
    '<path d="M250 98h56v28h-56zM190 126h82v28h-82zM160 154h42v28h-42zM130 182h34v28h-34z" fill="#fff"/>'+
    '<path d="M110 58 L98 34 M200 58 L200 32 M290 58 L302 34" fill="none" '+K+'/>'; },
  bag: function(a){ return ''+
    '<path d="M150 150 Q150 70 200 70 Q250 70 250 150" fill="none" '+K+'/>'+
    '<path d="M84 140 L316 140 L336 354 L64 354 Z" fill="#fff" '+K+'/>'+
    '<path d="M84 140 L316 140 L322 206 L78 206 Z" fill="'+a+'" '+K+'/>'+
    '<circle cx="150" cy="168" r="9" fill="'+C.black+'"/><circle cx="250" cy="168" r="9" fill="'+C.black+'"/>'+
    '<path d="M150 168 Q150 250 200 250 Q250 250 250 168" fill="none" stroke="#171715" stroke-width="8" stroke-linecap="round"/>'; },
  ringlight: function(a){ return ''+
    '<path d="M200 262 L128 378 M200 262 L200 384 M200 262 L272 378" fill="none" '+K+'/>'+
    '<rect x="190" y="230" width="20" height="44" fill="#fff" '+K+'/>'+
    '<circle cx="200" cy="140" r="118" fill="'+a+'" '+K+'/>'+
    '<circle cx="200" cy="140" r="74" fill="#fff" '+K+'/>'+
    '<rect x="168" y="78" width="64" height="124" rx="12" fill="#fff" '+K+'/>'+
    '<circle cx="200" cy="96" r="6" fill="'+C.black+'"/>'+
    '<path d="M184 188 L216 188" fill="none" stroke="#171715" stroke-width="6" stroke-linecap="round"/>'; },
  camera: function(a){ return ''+
    '<path d="M150 136 L170 100 L250 100 L270 136" fill="#fff" '+K+'/>'+
    '<rect x="60" y="132" width="280" height="200" rx="26" fill="#fff" '+K+'/>'+
    '<circle cx="200" cy="232" r="78" fill="'+a+'" '+K+'/>'+
    '<circle cx="200" cy="232" r="38" fill="#fff" '+K+'/>'+
    '<circle cx="186" cy="218" r="10" fill="'+C.black+'"/>'+
    '<rect x="282" y="154" width="34" height="20" rx="5" fill="'+C.black+'"/>'; },
  contract: function(a){ return ''+
    '<g transform="rotate(-6 200 200)"><rect x="96" y="44" width="208" height="300" rx="8" fill="#fff" '+K+'/>'+
    '<path d="M132 98h136M132 134h136M132 170h96M132 206h120" fill="none" stroke="#171715" stroke-width="8" stroke-linecap="round"/>'+
    '<path d="M136 286 C156 252 172 300 192 270 S226 290 250 268" fill="none" stroke="'+a+'" stroke-width="10" stroke-linecap="round"/>'+
    '<path d="M132 308h140" fill="none" stroke="#171715" stroke-width="6" stroke-linecap="round"/></g>'+
    '<g transform="rotate(38 300 250)"><rect x="284" y="150" width="34" height="170" rx="8" fill="'+a+'" '+K+'/>'+
    '<path d="M284 320 L301 356 L318 320 Z" fill="#fff" '+K+'/></g>'; },
  clipboard: function(a){ return ''+
    '<rect x="88" y="62" width="224" height="300" rx="16" fill="#fff" '+K+'/>'+
    '<rect x="150" y="40" width="100" height="46" rx="10" fill="'+a+'" '+K+'/>'+
    '<rect x="124" y="126" width="30" height="30" rx="4" fill="'+a+'" stroke="#171715" stroke-width="7"/>'+
    '<path d="M174 141h104" fill="none" stroke="#171715" stroke-width="8" stroke-linecap="round"/>'+
    '<rect x="124" y="190" width="30" height="30" rx="4" fill="#fff" stroke="#171715" stroke-width="7"/>'+
    '<path d="M174 205h84" fill="none" stroke="#171715" stroke-width="8" stroke-linecap="round"/>'+
    '<rect x="124" y="254" width="30" height="30" rx="4" fill="#fff" stroke="#171715" stroke-width="7"/>'+
    '<path d="M174 269h96" fill="none" stroke="#171715" stroke-width="8" stroke-linecap="round"/>'+
    '<path d="M128 140l8 9 14-18" fill="none" stroke="#171715" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>'; },
  chat: function(a){ return ''+
    '<path d="M54 92 Q54 66 80 66 L248 66 Q274 66 274 92 L274 176 Q274 202 248 202 L130 202 L84 240 L92 202 L80 202 Q54 202 54 176 Z" fill="#fff" '+K+'/>'+
    '<circle cx="118" cy="134" r="11" fill="'+C.black+'"/><circle cx="164" cy="134" r="11" fill="'+C.black+'"/><circle cx="210" cy="134" r="11" fill="'+C.black+'"/>'+
    '<path d="M136 214 Q136 190 162 190 L320 190 Q346 190 346 214 L346 300 Q346 326 320 326 L310 326 L318 364 L272 326 L162 326 Q136 326 136 300 Z" fill="'+a+'" '+K+'/>'+
    '<path d="M180 240h120M180 276h80" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round"/>'; },
  coins: function(a){ var s='', i, y; for(i=4;i>=0;i--){ y = 120 + i*44;
      s += '<path d="M110 '+y+' L110 '+(y+36)+' A90 26 0 0 0 290 '+(y+36)+' L290 '+y+'" fill="'+(i%2?'#fff':a)+'" '+K+'/>'+
           '<ellipse cx="200" cy="'+y+'" rx="90" ry="26" fill="'+(i%2?'#fff':a)+'" '+K+'/>'; }
    return s+'<path d="M300 92 L336 62 M318 120 L360 112" fill="none" '+K+'/>'; },
  pricetag: function(a){ return ''+
    '<g transform="rotate(-6 200 230)">'+
    '<path d="M200 140 C176 90 214 52 250 30" fill="none" stroke="#171715" stroke-width="8" stroke-linecap="round"/>'+
    '<path d="M136 92 L264 92 L310 150 L310 368 Q310 382 296 382 L104 382 Q90 382 90 368 L90 150 Z" fill="'+a+'" '+K+'/>'+
    '<circle cx="200" cy="140" r="17" fill="#fff" '+K+'/>'+
    '<text x="200" y="272" text-anchor="middle" font-family="Outfit,sans-serif" font-weight="700" font-size="100" letter-spacing="-3" fill="#fff" stroke="#171715" stroke-width="6" paint-order="stroke" stroke-linejoin="round">30%</text>'+
    '<path d="M134 318 L266 318" fill="none" stroke="#171715" stroke-width="8" stroke-linecap="round"/>'+
    '<path d="M134 348 L226 348" fill="none" stroke="#171715" stroke-width="8" stroke-linecap="round" opacity=".45"/></g>'; },
  magnifier: function(a){ return ''+
    '<path d="M262 262 L346 346" fill="none" stroke="#171715" stroke-width="34" stroke-linecap="round"/>'+
    '<path d="M262 262 L346 346" fill="none" stroke="'+a+'" stroke-width="16" stroke-linecap="round"/>'+
    '<circle cx="180" cy="180" r="120" fill="#fff" '+K+'/>'+
    '<path d="M110 146 Q110 126 130 126 L230 126 Q250 126 250 146 L250 200 Q250 220 230 220 L156 220 L126 246 L130 220 Q110 220 110 200 Z" fill="'+a+'" stroke="#171715" stroke-width="7" stroke-linejoin="round"/>'+
    '<circle cx="146" cy="173" r="8" fill="#fff"/><circle cx="180" cy="173" r="8" fill="#fff"/><circle cx="214" cy="173" r="8" fill="#fff"/>'; }
};
function illo(name, accent, x, y, size){
  var f = ILLO[name] || ILLO.megaphone;
  return '<g transform="translate('+x+' '+y+') scale('+(size/400)+')">'+f(accent)+'</g>';
}

/* ---------------- compositions ---------------- */
function frame(id, ground, inner, defs){
  var bg = ground==='alabaster' ? C.alabaster : C.black, t = tone(ground);
  return '<svg viewBox="0 0 '+W+' '+H+'" xmlns="http://www.w3.org/2000/svg" role="img" style="display:block;width:100%;height:auto">'+
    '<defs>'+patternDef(id+'p', t[0], t[1])+patternDef(id+'c', tone('colour')[0], tone('colour')[1])+(defs||'')+'</defs>'+
    '<rect width="'+W+'" height="'+H+'" fill="'+bg+'"/><rect width="'+W+'" height="'+H+'" fill="url(#'+id+'p)"/>'+inner+'</svg>';
}
function photoFill(id, url, box, pos){ box = box || [0,0,W,H]; return '<image href="'+xe(url)+'" x="'+box[0]+'" y="'+box[1]+'" width="'+box[2]+'" height="'+box[3]+'" preserveAspectRatio="'+(pos||'xMidYMid')+' slice" clip-path="url(#'+id+')"/>'; }

var COMP = {
  object: function(s, id){
    var c = CAT[s.cat], g = s.ground || 'alabaster', o = '';
    if(c.shape==='step'){
      var bx=330, by=150, bw=760, bh=810, top2 = by+bh*0.25;
      o += rects(stepRects(bx,by,bw,bh), c.col) + rects(stepRects(bx,by,bw,bh), 'url(#'+id+'c)');
      if(s.on!=null){ var sr = stepRects(bx,by,bw,bh)[s.on], sz = s.size||220; o += illo(s.illo||'megaphone', c.col, sr[0]+sr[2]/2-sz/2, sr[1]-sz*0.94, sz); }
      else o += illo(s.illo||'megaphone', c.col, bx+bw*0.3667+4, top2-292, 300);
    } else if(c.shape==='oval'){
      o += '<ellipse cx="820" cy="330" rx="250" ry="300" fill="'+c.col+'"/><ellipse cx="820" cy="330" rx="250" ry="300" fill="url(#'+id+'c)"/>';
      o += illo(s.illo||'ringlight', C.black, 640, 170, 360);
    } else {
      var t=262, gp=16, x0=560, y0=64;
      o += rects([[x0,y0,t,t],[x0+t+gp,y0,t,t],[x0,y0+t+gp,t,t]], c.col) + rects([[x0,y0,t,t],[x0+t+gp,y0,t,t],[x0,y0+t+gp,t,t]], 'url(#'+id+'c)');
      o += '<rect x="'+(x0+t+gp)+'" y="'+(y0+t+gp)+'" width="'+t+'" height="'+t+'" fill="none" stroke="'+c.col+'" stroke-width="8"/>';
      o += illo(s.illo||'contract', C.black, x0+t+gp/2-170, y0+t+gp/2-170, 340);
    }
    return frame(id, g, o + (s.label!==false ? tab(s.cat, g, M, H-M) : ''));
  },
  spotlight: function(s, id){
    var c = CAT[s.cat], g = s.ground || 'black', o = '', d = '', url = s.photo;
    if(c.shape==='step'){
      d = '<clipPath id="'+id+'k"><rect x="470" y="0" width="730" height="675"/></clipPath>';
      o += photoFill(id+'k', url, [470,0,730,675], s.pos);
      var r = stepRects(330, 330, 420, 448);
      o += rects(r, c.col) + rects(r, 'url(#'+id+'c)');
    } else if(c.shape==='oval'){
      d = '<clipPath id="'+id+'k"><ellipse cx="800" cy="338" rx="236" ry="296"/></clipPath>';
      o += '<ellipse cx="740" cy="372" rx="236" ry="296" fill="'+c.col+'"/><ellipse cx="740" cy="372" rx="236" ry="296" fill="url(#'+id+'c)"/>' + photoFill(id+'k', url, [564,42,472,592], 'xMidYMin');
    } else {
      var t=186, gp=12, x0=560, y0=58, big=t*2+gp;
      d = '<clipPath id="'+id+'k"><rect x="'+x0+'" y="'+y0+'" width="'+big+'" height="'+big+'"/></clipPath>';
      var others = [[x0+big+gp,y0,t,t],[x0+big+gp,y0+t+gp,t,t],[x0,y0+big+gp,t,t],[x0+t+gp,y0+big+gp,t,t],[x0+big+gp,y0+big+gp,t,t]];
      o += rects([others[0],others[2],others[4]], c.col) + rects([others[0],others[2],others[4]], 'url(#'+id+'c)');
      o += rects([others[1],others[3]], 'none', ' stroke="'+c.col+'" stroke-width="6"');
      o += photoFill(id+'k', url, [x0,y0,big,big]);
    }
    return frame(id, g, o + (s.label!==false ? tab(s.cat, g, M, H-M) : ''), d);
  },
  statement: function(s, id){
    var c = CAT[s.cat], o = '', inset = 30, words = (s.phrase||'Reach is rented. Belief is earned.').split(' '), lines = [], cur = '';
    (s.phrase||'Reach is rented. Belief is earned.').split(/(?<=[.?!])\s+/).forEach(function(sent){ cur = ''; sent.split(' ').forEach(function(w){ if((cur+' '+w).trim().length > 16){ lines.push(cur.trim()); cur = w; } else cur += ' '+w; }); lines.push(cur.trim()); });
    var size = lines.length > 3 ? 92 : 112;
    o += '<rect width="'+W+'" height="'+H+'" fill="'+c.col+'"/><rect width="'+W+'" height="'+H+'" fill="url(#'+id+'c)"/>';
    o += '<rect x="'+inset+'" y="'+inset+'" width="'+(W-inset*2)+'" height="'+(H-inset*2)+'" fill="'+C.black+'"/><rect x="'+inset+'" y="'+inset+'" width="'+(W-inset*2)+'" height="'+(H-inset*2)+'" fill="url(#'+id+'p)"/>';
    o += lines.map(function(l,i){ return '<text x="88" y="'+(80+size*(i+1)*1.0)+'" font-family="'+DISPLAY+'" font-weight="700" font-size="'+size+'" letter-spacing="-2" fill="'+C.alabaster+'">'+l.replace(/&/g,'&amp;').replace(/</g,'&lt;')+'</text>'; }).join('');
    o += glyph(c.shape, W-inset-56-170, H-inset-56-170, 170, c.col);
    if(s.label!==false) o += tab(s.cat, 'black', 88, H-inset-52);
    return frame(id, 'black', o);
  },
  chorus: function(s, id){
    var c = CAT[s.cat], g = s.ground || 'black', o = '', d = '', ph = s.photos || [], pi = 0;
    var ink = g==='alabaster' ? C.black : C.alabaster, soft = g==='alabaster' ? '#fff' : '#2A2926';
    var big = c.shape==='step', cols = big?4:5, rows = big?2:3, cw = big?168:128, ch = big?240:160, gx = big?34:20, gy = big?40:18, x0 = 1200-M-cols*cw-(cols-1)*gx, y0 = 60;
    var lit = s.lit || [7];
    for(var r=0;r<rows;r++) for(var k=0;k<cols;k++){
      var i = r*cols+k, x = x0+k*(cw+gx), y = y0+r*(ch+gy), on = lit.indexOf(i)>-1, fill = (i*7)%5===0 ? c.col : ((i*3)%4===0 ? ink : soft);
      if(c.shape==='oval'){
        if(on && ph.length){ d += '<clipPath id="'+id+'o'+i+'"><ellipse cx="'+(x+cw/2)+'" cy="'+(y+ch/2)+'" rx="'+(cw/2)+'" ry="'+(ch/2)+'"/></clipPath>';
          o += '<ellipse cx="'+(x+cw/2)+'" cy="'+(y+ch/2)+'" rx="'+(cw/2)+'" ry="'+(ch/2)+'" fill="'+c.col+'"/><image href="'+xe(ph[pi++%ph.length])+'" x="'+x+'" y="'+y+'" width="'+cw+'" height="'+ch+'" preserveAspectRatio="xMidYMid slice" clip-path="url(#'+id+'o'+i+')"/>'; }
        else o += '<ellipse cx="'+(x+cw/2)+'" cy="'+(y+ch/2)+'" rx="'+(cw/2)+'" ry="'+(ch/2)+'" fill="'+fill+'"/>';
      } else if(c.shape==='step'){
        o += rects(stepRects(x, y, cw, ch), (on || i===2 || i===5) ? c.col : (i===7 ? ink : soft));
      } else {
        if(on && ph.length){ d += '<clipPath id="'+id+'o'+i+'"><rect x="'+x+'" y="'+(y+(ch-cw)/2)+'" width="'+cw+'" height="'+cw+'"/></clipPath>';
          o += '<image href="'+xe(ph[pi++%ph.length])+'" x="'+x+'" y="'+(y+(ch-cw)/2)+'" width="'+cw+'" height="'+cw+'" preserveAspectRatio="xMidYMid slice" clip-path="url(#'+id+'o'+i+')"/>'; }
        else if(fill===soft) o += '<rect x="'+(x+3)+'" y="'+(y+(ch-cw)/2+3)+'" width="'+(cw-6)+'" height="'+(cw-6)+'" fill="none" stroke="'+c.col+'" stroke-width="6"/>';
        else o += '<rect x="'+x+'" y="'+(y+(ch-cw)/2)+'" width="'+cw+'" height="'+cw+'" fill="'+fill+'"/>';
      }
    }
    return frame(id, g, o + (s.label!==false ? tab(s.cat, g, M, H-M) : ''), d);
  },
  scene: function(s, id){
    /* illustration-led scene: people from the article, drawn in the guideline line style, accent in the category colour,
       standing in front of a large category shape. art = a transparent PNG already recoloured to the category accent. */
    var c = CAT[s.cat], o = '', sb = s.shapeBox, ab = s.artBox || [380, 40, 520, 600];
    if(c.shape==='step'){ sb = sb || [600,170,600,505]; o += rects(stepRects(sb[0],sb[1],sb[2],sb[3]), c.col); }
    else if(c.shape==='oval'){ sb = sb || [700,90,420,560]; o += '<ellipse cx="'+(sb[0]+sb[2]/2)+'" cy="'+(sb[1]+sb[3]/2)+'" rx="'+(sb[2]/2)+'" ry="'+(sb[3]/2)+'" fill="'+c.col+'"/>'; }
    else { sb = sb || [740,120,560]; var g = sb[2]*0.05, t = (sb[2]-g)/2, x = sb[0], y = sb[1];
      o += rects([[x,y,t,t],[x,y+t+g,t,t],[x+t+g,y+t+g,t,t]], c.col) + '<rect x="'+(x+t+g+sb[2]*0.025)+'" y="'+(y+sb[2]*0.025)+'" width="'+(t-sb[2]*0.05)+'" height="'+(t-sb[2]*0.05)+'" fill="none" stroke="'+c.col+'" stroke-width="'+(sb[2]*0.05)+'"/>'; }
    if(s.art) o += '<image href="'+xe(s.art)+'" x="'+ab[0]+'" y="'+ab[1]+'" width="'+ab[2]+'" height="'+ab[3]+'" preserveAspectRatio="xMidYMax meet"/>';
    if(s.label!==false) o += tab(s.cat, 'alabaster', M, H-M);
    return frame(id, 'alabaster', o);
  },
  feed: function(s, id){
    /* a cut-out person on the category colour, with the article's idea as two or three social posts around them.
       format 'wide' = 1200 x 675 (article cover), 'card' = 1200 x 800 (3:2 featured card: fills it edge to edge). */
    var c = CAT[s.cat], card = s.format==='card', h = card ? 800 : 675, o = '', d = '';
    var esc = function(t){ return String(t||'').replace(/&/g,'&amp;').replace(/</g,'&lt;'); };
    var slots = card ? [[70,190,330,-3],[800,160,330,3],[830,500,300,-2]] : [[40,120,330,-3],[830,90,330,3],[860,420,300,-2]];
    var pb = s.personBox || (card ? [300,140,600,660] : [300,90,600,585]);
    o += '<rect width="'+W+'" height="'+h+'" fill="'+c.col+'"/><rect width="'+W+'" height="'+h+'" fill="url(#'+id+'c)"/>';
    if(s.person) o += '<image href="'+xe(s.person)+'" x="'+pb[0]+'" y="'+pb[1]+'" width="'+pb[2]+'" height="'+pb[3]+'" preserveAspectRatio="xMidYMax meet"/>';
    (s.posts||[]).slice(0,3).forEach(function(p, i){
      var sl = slots[i], x = sl[0], y = sl[1], w = sl[2], r = sl[3], tx = x+14, ty = y+14;
      o += '<g opacity="'+(p.faded?.45:1)+'" transform="rotate('+r+' '+x+' '+y+')"><rect x="'+x+'" y="'+y+'" width="'+w+'" height="96" rx="14" fill="#FFFDF8"/>';
      if(p.thumb){ d += '<clipPath id="'+id+'t'+i+'"><rect x="'+tx+'" y="'+ty+'" width="68" height="68" rx="10"/></clipPath>';
        o += '<rect x="'+tx+'" y="'+ty+'" width="68" height="68" rx="10" fill="'+C.alabaster+'"/><image href="'+xe(p.thumb)+'" x="'+tx+'" y="'+ty+'" width="68" height="68" preserveAspectRatio="xMidYMin slice" clip-path="url(#'+id+'t'+i+')"/>'; }
      else { o += '<rect x="'+tx+'" y="'+ty+'" width="68" height="68" rx="10" fill="'+(p.faded ? C.black : '#3A2F26')+'"/>'; if(!p.faded) o += glyph(c.shape, tx+16, ty+16, 36, c.col); }
      o += '<text x="'+(x+98)+'" y="'+(y+42)+'" font-family="'+SANS+'" font-weight="600" font-size="19" fill="'+C.black+'">'+esc(p.title)+'</text>';
      o += '<text x="'+(x+98)+'" y="'+(y+70)+'" font-family="'+SANS+'" font-weight="500" font-size="15" fill="#6d6862">'+esc(p.meta)+'</text></g>';
    });
    if(s.label!==false){ var ly = card ? h-M-12 : h-M; o += '<g>'+glyph(c.shape, M, ly-34, 38, C.black)+'<text x="'+(M+54)+'" y="'+ly+'" font-family="'+SANS+'" font-weight="600" font-size="36" fill="'+C.black+'">'+c.name+'</text></g>'; }
    return '<svg viewBox="0 0 '+W+' '+h+'" xmlns="http://www.w3.org/2000/svg" role="img" style="display:block;width:100%;height:auto"><defs>'+patternDef(id+'c', tone('colour')[0], tone('colour')[1])+d+'</defs>'+o+'</svg>';
  },
  measure: function(s, id){
    var c = CAT[s.cat], g = s.ground || 'black', ink = g==='alabaster' ? C.black : C.alabaster, mute = g==='alabaster' ? 'rgba(23,23,21,.14)' : 'rgba(242,238,227,.16)', o = '';
    o += '<text x="'+M+'" y="300" font-family="'+SANS+'" font-weight="600" font-size="210" letter-spacing="-8" fill="'+ink+'">'+xe(s.figure||'3')+'</text>';
    o += '<text x="'+(M+6)+'" y="372" font-family="'+SANS+'" font-weight="500" font-size="44" fill="'+ink+'" opacity=".78">'+xe(s.caption||'signals that show belief')+'</text>';
    var base = 590, x0 = 600, n = 5, bw = 92, gap = 22;
    if(s.bars && c.shape==='step'){
      var bwide = 190, bgap = 40, bx0 = 1200-M-s.bars.length*bwide-(s.bars.length-1)*bgap, top = Math.max.apply(null, s.bars.map(function(b){return b.value;}));
      s.bars.forEach(function(b, i){ var bx = bx0+i*(bwide+bgap), bh = Math.round(430*b.value/top), on = !!b.lit;
        o += '<rect x="'+bx+'" y="'+(base-bh)+'" width="'+bwide+'" height="'+bh+'" fill="'+(on?c.col:mute)+'"/>'+(on?'<rect x="'+bx+'" y="'+(base-bh)+'" width="'+bwide+'" height="'+bh+'" fill="url(#'+id+'c)"/>':'');
        o += '<text x="'+(bx+20)+'" y="'+(base-bh+58)+'" font-family="'+SANS+'" font-weight="600" font-size="44" fill="'+(on?C.black:ink)+'">'+xe(b.value)+'</text>';
        o += '<text x="'+bx+'" y="'+(base+62)+'" font-family="'+SANS+'" font-weight="500" font-size="30" fill="'+ink+'" opacity=".78">'+xe(b.label)+'</text>'; });
      o += '<path d="M'+(bx0-20)+' '+(base+18)+'H'+(1200-M)+'" stroke="'+ink+'" stroke-width="3" opacity=".5"/>';
      return frame(id, g, o + (s.label!==false ? tab(s.cat, g, M, H-M) : ''));
    }
    for(var i=0;i<n;i++){
      var x = x0+i*(bw+gap), hgt = 90+i*95, last = i===n-1;
      if(c.shape==='step') o += '<rect x="'+x+'" y="'+(base-hgt)+'" width="'+bw+'" height="'+hgt+'" fill="'+(last?c.col:mute)+'"/>'+(last?'<rect x="'+x+'" y="'+(base-hgt)+'" width="'+bw+'" height="'+hgt+'" fill="url(#'+id+'c)"/>':'');
      else if(c.shape==='oval'){ var ry = 26+i*30; o += '<ellipse cx="'+(x+bw/2)+'" cy="'+(base-ry)+'" rx="'+(bw/2)+'" ry="'+ry+'" fill="'+(last?c.col:mute)+'"/>'; }
      else { for(var j=0;j<=i;j++) o += '<rect x="'+x+'" y="'+(base-(j+1)*(bw+10)+10)+'" width="'+bw+'" height="'+bw+'" fill="'+(last?c.col:mute)+'"/>'; }
    }
    o += '<path d="M'+(x0-20)+' '+(base+18)+'H'+(1200-M)+'" stroke="'+ink+'" stroke-width="3" opacity=".5"/>';
    return frame(id, g, o + (s.label!==false ? tab(s.cat, g, M, H-M) : ''));
  }
};


export function coverSvg(spec) { const id = 'v' + (++uid); return (COMP[spec.comp] || COMP.object)(spec, id); }
export const COLOURS = C;
export const CATEGORIES = CAT;
export const OBJECTS = Object.keys(ILLO);
export function objectSvg(name, accent) { return '<svg viewBox="0 0 400 400" xmlns="http://www.w3.org/2000/svg">' + ILLO[name](accent || C.orange) + '</svg>'; }
