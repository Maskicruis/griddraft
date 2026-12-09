'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
(async()=>{
 const sharp=require(process.env.GRIDDRAFT_SHARP||'sharp'),root=path.join(__dirname,'../ui'),svg=await fs.readFile(path.join(root,'griddraft.svg'));
 const sizes=[16,24,32,48,64,128,256],images=[];for(const size of sizes)images.push(await sharp(svg).resize(size,size).png().toBuffer());
 await fs.writeFile(path.join(root,'griddraft.png'),images.at(-1));const header=Buffer.alloc(6+16*sizes.length);header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);let offset=header.length;
 for(let i=0;i<sizes.length;i++){const at=6+i*16;header[at]=header[at+1]=sizes[i]===256?0:sizes[i];header.writeUInt16LE(1,at+4);header.writeUInt16LE(32,at+6);header.writeUInt32LE(images[i].length,at+8);header.writeUInt32LE(offset,at+12);offset+=images[i].length;}
 await fs.writeFile(path.join(root,'griddraft.ico'),Buffer.concat([header,...images]));console.log('CRRC wind icon rendered at '+sizes.join(', ')+' px.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
