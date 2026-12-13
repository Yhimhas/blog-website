import test from 'node:test'
import assert from 'node:assert/strict'
import {effectScope} from 'vue'
import {useMusicLibrary} from '../src/useMusicLibrary.ts'
import {fetchVersionedMusicLibrary,MusicLibraryChanged} from '../src/musicLibraryApi.ts'
const source={id:'netease:123',title:'test',provider:'netease',sourceUrl:'https://music.163.com/playlist?id=123',syncStatus:'ready'}
const track=(id,title='test')=>({id:`netease:${id}`,externalId:String(id),title,provider:'netease',sourceUrl:`https://music.163.com/song?id=${id}`,availability:'unknown'})
function mockDocument(t,value){const old=Object.getOwnPropertyDescriptor(globalThis,'document');Object.defineProperty(globalThis,'document',{value,writable:true,configurable:true});t.after(()=>{if(old)Object.defineProperty(globalThis,'document',old);else delete globalThis.document})}
const flush=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r))}
test('version is sent on every page and a same-count replacement cannot mix pages',async t=>{
 let page=0;t.mock.method(globalThis,'fetch',async url=>{if(url.endsWith('/playlists'))return Response.json({data:[source],libraryVersion:'9'});assert.match(url,/libraryVersion=9/);page++;return page===1?Response.json({data:[track(1)],libraryVersion:'9',pagination:{total:2}}):Response.json({error:{code:'MUSIC_LIBRARY_CHANGED'}},{status:409})})
 await assert.rejects(fetchVersionedMusicLibrary(new AbortController().signal),MusicLibraryChanged)
})
test('visibility pauses polling; unchanged checks only update state; changed refresh is atomic and errors retain the old library',async t=>{
 const document=new EventTarget();document.visibilityState='visible';mockDocument(t,document);t.mock.timers.enable({apis:['setTimeout']})
 let version='1',reads=0,fail=false;t.mock.method(globalThis,'fetch',async url=>{
  if(fail)return new Response(null,{status:503});if(url.endsWith('/playlists'))return Response.json({data:[source],libraryVersion:version});reads++;return Response.json({data:[track(Number(version))],libraryVersion:version,pagination:{total:1}})
 })
 const scope=effectScope(),lib=scope.run(()=>useMusicLibrary());t.after(()=>scope.stop());await flush();assert.equal(lib.status.value,'ready');assert.equal(reads,1)
 t.mock.timers.tick(60000);await flush();assert.equal(reads,1)
 version='2';t.mock.timers.tick(60000);await flush();assert.equal(reads,2);assert.equal(lib.playlists.value[0].tracks[0].id,'netease:2');assert.equal(lib.updated.value,'曲库已更新')
 document.visibilityState='hidden';document.dispatchEvent(new Event('visibilitychange'));t.mock.timers.tick(120000);await flush();assert.equal(reads,2)
 document.visibilityState='visible';document.dispatchEvent(new Event('visibilitychange'));await flush();assert.equal(reads,2)
 fail=true;t.mock.timers.tick(60000);await flush();assert.equal(lib.status.value,'ready');assert.equal(lib.playlists.value[0].tracks[0].id,'netease:2');assert.match(lib.refreshError.value,/保留/)
 scope.stop();t.mock.timers.tick(60000);await flush();assert.equal(reads,2)
})
test('one conflict retries the whole batch once; repeated conflicts preserve the successful prior snapshot',async t=>{
 mockDocument(t,undefined)
 let version='1',conflicts=0,sourceReads=0;t.mock.method(globalThis,'fetch',async url=>{if(url.endsWith('/playlists')){sourceReads++;return Response.json({data:[source],libraryVersion:version})};if(conflicts>0){conflicts--;return Response.json({error:{code:'MUSIC_LIBRARY_CHANGED'}},{status:409})};return Response.json({data:[track(Number(version))],libraryVersion:version,pagination:{total:1}})})
 const scope=effectScope(),lib=scope.run(()=>useMusicLibrary());t.after(()=>scope.stop());await flush();version='2';conflicts=1;await lib.reload();assert.equal(sourceReads,3);assert.equal(lib.playlists.value[0].tracks[0].id,'netease:2')
 version='3';conflicts=2;await lib.reload();assert.equal(sourceReads,5);assert.equal(lib.playlists.value[0].tracks[0].id,'netease:2');assert.equal(lib.status.value,'ready')
})
