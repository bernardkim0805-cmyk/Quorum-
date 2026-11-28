/** Browser-independent temporal capture. Raw frames are bounded and never persisted. */
export function createFrameWindow({ windowMs = 30000, maxFrames = 60, maxBytes = 6000000 } = {}) {
  let frames = [], bytes = 0
  function prune(at) {
    while (frames.length && (at - frames[0].at > windowMs || frames.length > maxFrames || bytes > maxBytes)) bytes -= frames.shift().data.length
  }
  return {
    add(frame, at) {
      if (!frame || typeof frame.data !== 'string' || frame.data.length > maxBytes) return
      frames.push({ ...frame, at }); bytes += frame.data.length; prune(at)
    },
    select(at, maximum = 12) {
      prune(at)
      if (!frames.length) return []
      const count = Math.min(maximum, frames.length)
      return Array.from({ length: count }, (_, i) => {
        const f = frames[count === 1 ? frames.length - 1 : Math.round(i * (frames.length - 1) / (count - 1))]
        return { timestamp: f.timestamp, data: f.data }
      })
    },
    clear() { frames = []; bytes = 0 },
    stats() { return { frames: frames.length, bytes } },
  }
}

/** Explicit start is the only authorization to run this scheduler. No retry or queued analyses. */
export function createObservationLoop({ capture, analyze, onResult, onStop = () => {}, onError = () => {}, now = () => performance.now(), schedule = setInterval, cancelSchedule = clearInterval, limits = {} }) {
  const options = { sampleMs: 500, intervalMs: 5000, durationMs: 300000, windowMs: 30000, bufferFrames: 60, bufferBytes: 6000000, maxFrames: 12, ...limits }
  const window = createFrameWindow({ windowMs: options.windowMs, maxFrames: options.bufferFrames, maxBytes: options.bufferBytes })
  let running = false, paused = false, epoch = 0, timer = null, started = 0, lastSample = -Infinity, lastAnalysis = 0, captureBusy = false, analysisBusy = false
  function stop(reason = 'stopped') {
    if (!running && !paused) { window.clear(); return false }
    running = false; paused = false; epoch++; cancelSchedule(timer); timer = null; window.clear(); onStop(reason); return true
  }
  async function tick() {
    if (!running && !paused) return
    if (now() - started >= options.durationMs) { stop('duration_limit'); return }
    if (paused) { window.select(now(), options.maxFrames); return }
    const ticket = epoch
    if (!captureBusy && now() - lastSample >= options.sampleMs) {
      captureBusy = true; lastSample = now()
      try { const frame = await capture(); if (running && ticket === epoch) window.add(frame, now()) }
      catch (e) { if (running && ticket === epoch) { stop('capture_failed'); onError(e) } }
      finally { captureBusy = false }
    }
    if (!running || ticket !== epoch || analysisBusy || now() - lastAnalysis < options.intervalMs) return
    const selected = window.select(now(), options.maxFrames)
    if (selected.length < 2) return
    analysisBusy = true; lastAnalysis = now()
    try {
      const result = await analyze(selected)
      if (running && ticket === epoch) onResult(result)
    } catch (e) { if (running && ticket === epoch) { stop('analysis_failed'); onError(e) } }
    finally { selected.length = 0; analysisBusy = false }
  }
  return {
    start() {
      if (running || paused || captureBusy || analysisBusy) return false
      window.clear(); running = true; epoch++; started = now(); lastSample = -Infinity; lastAnalysis = now()
      timer = schedule(() => { void tick() }, options.sampleMs); return true
    },
    pause() { if (!running) return false; running = false; paused = true; epoch++; return true },
    resume() {
      if (!paused || analysisBusy || captureBusy) return false
      if (now() - started >= options.durationMs) { stop('duration_limit'); return false }
      paused = false; running = true; epoch++; lastSample = -Infinity; lastAnalysis = now(); return true
    },
    snapshot: () => window.select(now(), options.maxFrames),
    stop, tick,
    state: () => ({ running, paused, analysisBusy, ...window.stats() }),
  }
}
