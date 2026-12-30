// OFF separate audio-bearing structural candidate derived from reviewed visual writer.
// Minimal uncompressed ZIP/OOXML: all XML text is escaped; no active content,
// macros, hyperlinks, external relationships or template loading.
import {crc32} from 'node:zlib';
function zip(entries){const locals=[],central=[];let offset=0;for(const [name,source] of entries){const key=Buffer.from(name),bytes=Buffer.from(source),crc=crc32(bytes),local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);local.writeUInt16LE(0x0800,6);local.writeUInt32LE(crc,14);local.writeUInt32LE(bytes.length,18);local.writeUInt32LE(bytes.length,22);local.writeUInt16LE(key.length,26);locals.push(local,key,bytes);
 const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x0800,8);c.writeUInt32LE(crc,16);c.writeUInt32LE(bytes.length,20);c.writeUInt32LE(bytes.length,24);c.writeUInt16LE(key.length,28);c.writeUInt32LE(offset,42);central.push(c,key);offset+=local.length+key.length+bytes.length;}
 const cd=Buffer.concat(central),end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(cd.length,12);end.writeUInt32LE(offset,16);return Buffer.concat([...locals,cd,end]);}
const xml=s=>String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&apos;");
const P='http://schemas.openxmlformats.org/presentationml/2006/main',A='http://schemas.openxmlformats.org/drawingml/2006/main',R='http://schemas.openxmlformats.org/officeDocument/2006/relationships',RP='http://schemas.openxmlformats.org/package/2006/relationships';
const prefix='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns='xmlns:p="'+P+'" xmlns:a="'+A+'" xmlns:r="'+R+'"';
const rels=items=>prefix+'<Relationships xmlns="'+RP+'">'+items.map(([id,type,target])=>'<Relationship Id="'+id+'" Type="'+R+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>';
const shapeTree='<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
const clr='<p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"/>';
const xfrm=(x,y,w,h)=>'<a:xfrm><a:off x="'+x+'" y="'+y+'"/><a:ext cx="'+w+'" cy="'+h+'"/></a:xfrm>';
function textShape(id,content,x,y,w,h,size){return '<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="Texto '+id+'"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>'+xfrm(x,y,w,h)+'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>'+String(content).split('\n').map(t=>'<a:p><a:r><a:rPr lang="pt-BR" sz="'+size+'"><a:solidFill><a:srgbClr val="172C40"/></a:solidFill></a:rPr><a:t>'+xml(t)+'</a:t></a:r></a:p>').join('')+'</p:txBody></p:sp>';}
const pic=(id,ref)=>'<p:pic><p:nvPicPr><p:cNvPr id="'+id+'" name="Imagem autorizada"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="'+ref+'"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>'+xfrm(7700000,1800000,3700000,3700000)+'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
export function pptxAudioLab(slides,readAsset,{audioMode,globalAudio=null}={}){
 // No legacy profile change; only exact reviewed narrow modes supplied by
 // the separate structural lab. Sound actions follow existing fictional
 // marker reader-probe structure; actual external reader is unqualified.
 if(!['global','perSlide'].includes(audioMode)||!slides.length||audioMode==='global'&&(!globalAudio||slides.some(s=>s.audioAssetId))||audioMode==='perSlide'&&(globalAudio!==null||!slides.some(s=>s.audioAssetId)))throw Error('audio structural selection unsupported');
 const entries=[],types=[],media=new Map(),add=(n,b)=>entries.push([n,b]);
 const part=(name,tag,body)=>{add(name,prefix+'<p:'+tag+' '+ns+'>'+body+'</p:'+tag+'>');types.push([name,'application/vnd.openxmlformats-officedocument.presentationml.'+({presentation:'presentation.main',slide:'slide',sldMaster:'slideMaster',sldLayout:'slideLayout'}[tag]??'slide')+'+xml']);};
 function asset(id,ext){const k=id+ext;if(!media.has(k)){const n='ppt/media/asset'+(media.size+1)+'.'+ext;add(n,readAsset(id));media.set(k,n);}return '../'+media.get(k).slice(4);}
 add('_rels/.rels',rels([['rId1','officeDocument','ppt/presentation.xml']]));
 const pr=[['rId1','slideMaster','slideMasters/slideMaster1.xml']];
 part('ppt/slideMasters/slideMaster1.xml','sldMaster','<p:cSld><p:spTree>'+shapeTree+'</p:spTree></p:cSld>'+clr+'<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles>');
 add('ppt/slideMasters/_rels/slideMaster1.xml.rels',rels([['rId1','slideLayout','../slideLayouts/slideLayout1.xml']]));
 part('ppt/slideLayouts/slideLayout1.xml','sldLayout','<p:cSld name="Em branco"><p:spTree>'+shapeTree+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>');
 add('ppt/slideLayouts/_rels/slideLayout1.xml.rels',rels([['rId1','slideMaster','../slideMasters/slideMaster1.xml']]));
 const refs=[];
 slides.forEach((s,i)=>{const n=i+1,rs=[['rId1','slideLayout','../slideLayouts/slideLayout1.xml']],ref='rId'+(n+1);pr.push([ref,'slide','slides/slide'+n+'.xml']);refs.push('<p:sldId id="'+(255+n)+'" r:id="'+ref+'"/>');
 let shapes=textShape(2,s.title,500000,500000,11000000,1100000,3200)+textShape(3,s.text+(s.question?'\n'+s.question:''),500000,1800000,s.image?6800000:11000000,4500000,2200);
 if(s.image){rs.push(['rId2','image',asset(s.image,'png')]);shapes+=pic(4,'rId2');}
 const sound=audioMode==='global'?(i===0?globalAudio:null):s.audioAssetId;
 let soundAction='';if(sound){rs.push(['rId3','audio',asset(sound,'wav')]);soundAction='<p:sndAc><p:stSnd loop="0"><p:snd r:embed="rId3" name="Áudio local autorizado"/></p:stSnd></p:sndAc>';}else if(audioMode==='perSlide')soundAction='<p:sndAc><p:endSnd/></p:sndAc>';
 const transition='<p:transition advClick="1" advTm="'+(s.duration*1000)+'"><p:cut/>'+soundAction+'</p:transition>';
 part('ppt/slides/slide'+n+'.xml','sld','<p:cSld><p:spTree>'+shapeTree+shapes+'</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>'+transition);
 // sld is the schema root; its MIME subtype is slide.
 types[types.length-1][1]='application/vnd.openxmlformats-officedocument.presentationml.slide+xml';
 add('ppt/slides/_rels/slide'+n+'.xml.rels',rels(rs));});
 part('ppt/presentation.xml','presentation','<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>'+refs.join('')+'</p:sldIdLst><p:sldSz cx="12192000" cy="6858000" type="screen16x9"/><p:notesSz cx="6858000" cy="9144000"/>');
 add('ppt/_rels/presentation.xml.rels',rels(pr));
 add('[Content_Types].xml',prefix+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="wav" ContentType="audio/wav"/>'+types.map(([n,t])=>'<Override PartName="/'+n+'" ContentType="'+t+'"/>').join('')+'</Types>');
 return zip(entries);
}
