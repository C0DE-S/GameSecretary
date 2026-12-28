let context: AudioContext | undefined

/** A short chime made on the spot, so that no sound file is needed. */
export function chime(volume: number): void {
  if (volume <= 0) return
  context ??= new AudioContext()
  const { currentTime: now, destination } = context
  void context.resume()
  ;[880, 1174.7, 1760].forEach((frequency, i) => {
    const start = now + i * 0.16
    const gain = new GainNode(context!, { gain: 0 })
    const tone = new OscillatorNode(context!, { type: 'sine', frequency })
    // The ear hears loudness by ratio, so the square feels even along the slider.
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(volume ** 2 * 0.6, start + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.7)
    tone.connect(gain).connect(destination)
    tone.start(start)
    tone.stop(start + 0.75)
  })
}
