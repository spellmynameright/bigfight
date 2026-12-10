export function audioUrl(name: string): string {
  return `${import.meta.env.BASE_URL}audio/${name}.mp3`;
}

export async function loadAudio(ctx: AudioContext, name: string): Promise<AudioBuffer> {
  const response = await fetch(audioUrl(name));
  if (!response.ok) throw new Error(`Audio file ${name}: HTTP ${response.status}`);
  return ctx.decodeAudioData(await response.arrayBuffer());
}

export function hold(param: AudioParam, when: number): void {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(when);
  } else {
    const value = param.value;
    param.cancelScheduledValues(when);
    param.setValueAtTime(value, when);
  }
}
