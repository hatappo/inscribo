import assert from 'node:assert/strict';
import {test} from 'node:test';
import {inspectImage, readMarkerImage, readMarkerEmoji, MAX_IMAGE_BYTES} from '../extension/comments/marker-image.ts';
function png(width=128,height=128,animated=false) {
  const bytes=Buffer.alloc(animated?53:45);Buffer.from('89504e470d0a1a0a','hex').copy(bytes);
  bytes.writeUInt32BE(13,8);bytes.write('IHDR',12);bytes.writeUInt32BE(width,16);bytes.writeUInt32BE(height,20);
  if(animated){bytes.writeUInt32BE(8,33);bytes.write('acTL',37);}else bytes.write('IEND',37);
  return bytes;
}
test('Image inspection bounds decode dimensions and rejects animations, spoofed types and malformed files',()=>{
  assert.deepEqual(inspectImage(png(300,80),'image/png'),{width:300,height:80});
  assert.throws(()=>inspectImage(png(4097,1),'image/png'),/4096/);
  assert.throws(()=>inspectImage(Buffer.alloc(MAX_IMAGE_BYTES+1),'image/png'),/5 MB/);
  for(const [bytes,type] of [[png(128,128,true),'image/png'],[png(),'image/jpeg'],[png().subarray(0,22),'image/png'],[Buffer.from('<svg/>'),'image/svg+xml'],[png(0,0),'image/png']]) assert.throws(()=>inspectImage(bytes,type),/static PNG/);
  const jpeg=Buffer.from([0xff,0xd8,0xff,0xe0,0,4,0,0,0xff,0xc2,0,8,8,0,100,1,44,0]);
  assert.deepEqual(inspectImage(jpeg,'image/jpeg'),{width:300,height:100});
  const webp=Buffer.alloc(30);webp.write('RIFF');webp.writeUInt32LE(22,4);webp.write('WEBPVP8X',8);webp.writeUInt32LE(10,16);webp[24]=127;webp[27]=63;
  assert.deepEqual(inspectImage(webp,'image/webp'),{width:128,height:64});webp[20]=2;
  assert.throws(()=>inspectImage(webp,'image/webp'),/static PNG/);
  // Truncation and malformed lengths must never escape validation or loop indefinitely.
  for(let i=0;i<png().length;i++) assert.throws(()=>inspectImage(png().subarray(0,i),'image/png'));
});
test('Stored marker images accept only bounded 128px PNG data URLs',()=>{
  const data=bytes=>'data:image/png;base64,'+bytes.toString('base64');
  assert.equal(readMarkerImage(data(png())),data(png()));
  for(const value of [null,{},'https://image.test/icon.png','data:image/svg+xml,<svg/>',data(png(64,64)),data(png(128,128,true)),data(Buffer.alloc(102401))]) assert.equal(readMarkerImage(value),null);
});

test('Emoji icons accept a single grapheme and reject prose, multiple symbols and oversized input',()=>{
  for(const emoji of ['😀','🌻','👍🏽','👩‍💻','👨‍👩‍👧‍👦','🇯🇵','1️⃣','❤️']) assert.equal(readMarkerEmoji(emoji),emoji);
  assert.equal(readMarkerEmoji('  🌻  '),'🌻');
  for(const value of ['',null,{},'hello','a😀','😀🌻','🇯','1','a'.repeat(65)]) assert.equal(readMarkerEmoji(value),null);
});
