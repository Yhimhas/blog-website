import { ref, computed, watch, onScopeDispose, inject, provide, getCurrentInstance } from 'vue';
import type { InjectionKey } from 'vue';
import { createPlayback, getPlayback, stopPlayback, playbackMessage, PlaybackError, unknownCapability } from './musicPlaybackApi.ts';
import type { MusicTrack } from './musicLibraryApi.ts';
import { mapTrack } from './musicLibraryApi.ts';
export type PlaybackMode='sequence'|'loop'|'single'|'shuffle';
const preferenceKey='lin-music-player-preferences-v1',progressKey='lin-music-player-progress-v1';
const playerKey: InjectionKey<ReturnType<typeof createMusicPlayer>> = Symbol('music-player');
export function provideMusicPlayer() {
    const player = createMusicPlayer();
    provide(playerKey, player);
    return player;
}
export function useMusicPlayer() {
    if (!getCurrentInstance()) return createMusicPlayer();
    return inject(playerKey, undefined) ?? provideMusicPlayer();
}
export function createMusicPlayer() {
    const state = ref('idle'), message = ref('选择一首曲目开始播放。'), currentTime = ref(0), duration = ref(0), volume = ref(0.7), track = ref<MusicTrack>(), queue = ref<MusicTrack[]>([]);
    const capability = ref(unknownCapability()), errorCode = ref('');
    const mode=ref<PlaybackMode>('sequence'),resumeHint=ref<{track:MusicTrack;seconds:number}|null>(null);
    try {const p=JSON.parse(localStorage.getItem(preferenceKey)||'{}');if(Number.isFinite(p.volume)&&p.volume>=0&&p.volume<=1)volume.value=p.volume;if(['sequence','loop','single','shuffle'].includes(p.mode))mode.value=p.mode;
        const saved=JSON.parse(localStorage.getItem(progressKey)||'null');if(saved&&Number.isFinite(saved.seconds)&&saved.seconds>=0&&saved.seconds<=604800)resumeHint.value={track:mapTrack(saved.track),seconds:saved.seconds};
    }catch{}
    const seekMode = ref('none');
    const canSeek = computed(() => seekMode.value === 'restart' && duration.value > 0 && ['playing', 'paused', 'buffering', 'blocked'].includes(state.value));
    let operations: Promise<void> = Promise.resolve();
    let audio: HTMLAudioElement | undefined, session = '', generation = 0;
    let releasing: Promise<void> = Promise.resolve();
    let lastSaved=0;
    function saveProgress(){if(!track.value||Date.now()-lastSaved<5000)return;lastSaved=Date.now();const t=track.value;try{localStorage.setItem(progressKey,JSON.stringify({track:{...t,provider:t.platform,author:t.artist,sourceUrl:t.url,availability:t.availability||'unknown'},seconds:seekMode.value==='restart'?currentTime.value:0}))}catch{}}
    function savePreferences(){try{localStorage.setItem(preferenceKey,JSON.stringify({volume:volume.value,mode:mode.value}))}catch{}}
    function setMode(value:PlaybackMode){if(!['sequence','loop','single','shuffle'].includes(value))return;mode.value=value;savePreferences()}
    function removeFromQueue(id:string){queue.value=queue.value.filter(t=>t.id!==id)}
    function playNext(t:MusicTrack){if(t.id===track.value?.id)return;const list=queue.value.filter(x=>x.id!==t.id);const i=list.findIndex(x=>x.id===track.value?.id);list.splice(i<0?0:i+1,0,t);queue.value=list}
    function nextTrack(offset=1,automatic=false){const list=queue.value;if(!list.length)return;const i=list.findIndex(t=>t.id===track.value?.id);
        if(automatic&&mode.value==='single')return track.value;
        if(mode.value==='shuffle'){const choices=list.filter(t=>t.id!==track.value?.id);return choices[Math.floor(Math.random()*choices.length)]||list[0]}
        const next=i+offset;if(next>=0&&next<list.length)return list[next];if(mode.value==='loop'||mode.value==='single')return list[(next+list.length)%list.length];
    }
    const media=typeof navigator!=='undefined'?'mediaSession' in navigator?navigator.mediaSession:undefined:undefined;
    function register(action:MediaSessionAction,handler:MediaSessionActionHandler){try{media?.setActionHandler(action,handler)}catch{}}
    if(media){register('play',()=>{if(state.value!=='playing')void toggle()});register('pause',()=>audio?.pause());register('stop',stop);register('previoustrack',()=>step(-1));register('nexttrack',()=>step(1));register('seekto',d=>{if(typeof d.seekTime==='number')void seek(d.seekTime)});register('seekbackward',d=>void seek(currentTime.value-(d.seekOffset||10)));register('seekforward',d=>void seek(currentTime.value+(d.seekOffset||10)))}
    watch([track,state,currentTime,duration],()=>{if(!media)return;try{media.playbackState=state.value==='playing'?'playing':state.value==='paused'?'paused':'none';if(track.value&&typeof MediaMetadata!=='undefined')media.metadata=new MediaMetadata({title:track.value.title,artist:track.value.artist,album:'Lin Music'});if(canSeek.value&&duration.value>0)media.setPositionState({duration:duration.value,position:Math.min(currentTime.value,duration.value),playbackRate:1})}catch{}});
    async function release() { const old = audio; audio = undefined; if (old) {
        old.pause();
        old.removeAttribute('src');
        old.load();
    } ; const id = session; session = ''; if (id)
        releasing = Promise.all([releasing, stopPlayback(id)]).then(() => {});
        await releasing; }
    function play(selected: MusicTrack, list: MusicTrack[], startSeconds = 0, paused = false) {
        const g = ++generation;
        audio?.pause();
        state.value = 'preparing';
        message.value = startSeconds > 0 ? '正在跳转到指定位置…' : '正在准备音频…';
        // Serialize release/create so rapid changes cannot leave an orphan session
        // or race the previous stop against the server's one-session limit.
        operations = operations.then(async () => {
            if (g === generation) await startPlay(selected, list, startSeconds, paused, g);
        });
        return operations;
    }
    async function startPlay(selected: MusicTrack, list: MusicTrack[], startSeconds: number, paused: boolean, g: number) {
        track.value = selected;
        resumeHint.value=null;
        queue.value = [...list];
        currentTime.value = startSeconds;
        duration.value = 0;
        capability.value = unknownCapability();
        errorCode.value = '';
        seekMode.value = 'none';
        await release();
        if (g !== generation)
            return;
        if (selected.platform !== 'bilibili' && selected.platform !== 'netease') {
            state.value = 'error';
            message.value = playbackMessage('PLAYBACK_UNSUPPORTED');
            return;
        }
        const c = new AbortController();
        try {
            let s = await createPlayback(selected.id, c.signal, startSeconds);
            if (g !== generation) {
                await stopPlayback(s.sessionId);
                return;
            }
            ;
            session = s.sessionId;
            const deadline = Date.now() + 26000;
            while (s.status === 'preparing') {
                await new Promise(r => setTimeout(r, 750));
                if (g !== generation)
                    return;
                if (Date.now() > deadline)
                    throw Error(playbackMessage('PLAYBACK_TIMEOUT'));
                s = await getPlayback(session, c.signal);
            }
            if (g !== generation)
                return;
            if (s.status !== 'ready' || !s.streamUrl)
                throw new PlaybackError(s.errorCode || 'UPSTREAM_UNAVAILABLE');
            capability.value = s.capability || unknownCapability();
            seekMode.value = s.seekMode || 'none';
            const offset = s.startSeconds ?? startSeconds;
            const a = new Audio();
            audio = a;
            a.preload = 'none';
            a.volume = volume.value;
            a.src = s.streamUrl;
            const cap = capability.value;
            const previewLength = cap.mediaKind === 'preview' ? (cap.previewEndSeconds ?? 0) - (cap.previewStartSeconds ?? 0) : 0;
            const knownDuration = cap.mediaKind === 'preview' ? Math.min(cap.streamDurationSeconds ?? previewLength, previewLength) : cap.streamDurationSeconds;
            const timelineDuration = knownDuration || cap.trackDurationSeconds || 0;
            duration.value = timelineDuration;
            const live = () => g === generation && audio === a;
            const updateDuration = () => { if (live() && !timelineDuration && Number.isFinite(a.duration) && a.duration > 0)
                duration.value = offset + a.duration; };
            a.addEventListener('loadedmetadata', updateDuration);
            a.addEventListener('durationchange', updateDuration);
            a.addEventListener('playing', () => { if (live()) {
                state.value = 'playing';
                message.value = '正在播放';
            } });
            a.addEventListener('waiting', () => { if (live()) {
                state.value = 'buffering';
                message.value = '正在缓冲…';
            } });
            a.addEventListener('pause', () => { if (live() && !a.ended) {
                state.value = 'paused';
                message.value = '已暂停';
            } });
            a.addEventListener('timeupdate', () => { if (live()) {
                currentTime.value = offset + a.currentTime;saveProgress();} });
            a.addEventListener('ended', () => { if (!live())
                return;
                if (capability.value.mediaKind === 'preview') {
                    state.value = 'preview-ended'; message.value = '试听结束，可前往原站收听。'; void release(); return;
                }
                state.value = 'ended'; message.value = capability.value.mediaKind === 'full' ? '播放结束' : '音频播放结束，完整性未确认。';const next=nextTrack(1,true);if(next)void play(next,queue.value);else void release(); });
            a.addEventListener('error', () => { if (live()) {
                state.value = 'error';
                message.value = '音频连接中断，请重新播放。';
                const id = session;
                void getPlayback(id).then(v => { if (live() && v.errorCode) {
                    errorCode.value = v.errorCode; message.value = playbackMessage(v.errorCode);
                } }).catch(() => { });
                void stopPlayback(id);
            } });
            if (paused) { state.value = 'paused'; message.value = '已定位，点击播放继续'; }
            else await resumeAudio(a, g);
        }
        catch (e) {
            if (g !== generation)
                return;
            state.value = 'error';
            errorCode.value = e instanceof PlaybackError ? e.code : '';
            message.value = e instanceof Error ? e.message : '播放失败，请重试';
            await release();
        }
    }
    async function resumeAudio(a: HTMLAudioElement, g: number) { try {
        await a.play();
    }
    catch (e) {
        if (g !== generation || audio !== a)
            return;
        if (e instanceof DOMException && e.name === 'NotAllowedError') {
            state.value = 'blocked';
            message.value = '点击继续播放';
        }
        else {
            state.value = 'error';
            message.value = '无法恢复音频，请重新播放。';
        }
    } }
    async function toggle() {
        if (!audio) {
            if (track.value)
                void play(track.value, queue.value);
            return;
        }
        ;
        const a = audio, g = generation;
        if (!a.paused) {
            a.pause();
            return;
        }
        try {
            const s = await getPlayback(session);
            if (g !== generation)
                return;
            if (!['ready', 'streaming', 'ended'].includes(s.status))
                throw Error();
            await resumeAudio(a, g);
        }
        catch {
            if (g === generation) {
                state.value = 'error';
                message.value = '播放会话已过期，请重新播放。';
            }
        }
    }
    function stop() { ++generation; void release(); state.value = 'stopped'; message.value = '已停止'; currentTime.value = 0;resumeHint.value=null;try{localStorage.removeItem(progressKey)}catch{} }
    function step(offset: number) {const next=nextTrack(offset);if(next)void play(next,queue.value)}
    function setVolume(v: number) { if(!Number.isFinite(v))return;volume.value = Math.min(1, Math.max(0, v)); if (audio)
        audio.volume = volume.value;savePreferences(); }
    async function seek(seconds: number) {
        if (!canSeek.value || !track.value || !Number.isFinite(seconds)) return;
        const target = Math.max(0, Math.min(seconds, duration.value - 0.1));
        await play(track.value, queue.value, target, state.value === 'paused' || state.value === 'blocked');
    }
    function resumeSaved(){const saved=resumeHint.value;if(saved)void play(saved.track,[saved.track],saved.seconds)}
    onScopeDispose(()=>{++generation;void release();if(media){for(const action of ['play','pause','stop','previoustrack','nexttrack','seekto','seekbackward','seekforward'] as MediaSessionAction[]){try{media.setActionHandler(action,null)}catch{}}}});
    return { state, message, currentTime, duration, volume, track, queue, capability, errorCode, canSeek, play, toggle, stop, step, setVolume, seek,mode,setMode,removeFromQueue,playNext,resumeHint,resumeSaved };
}
