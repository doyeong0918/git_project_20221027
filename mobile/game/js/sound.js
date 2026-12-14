"use strict";

/* =====================================================================
   [NEW] 소리 - 음원 파일 없이 브라우저의 Web Audio로 직접 만듭니다
   ===================================================================== */
const sound = (() => {
  let context = null, master = null, echo = null, noiseBuffer = null, oceanGain = null;
  let volume = 0.6;
  let nextMusicTime = 0;

  // 브라우저는 사용자가 한 번 클릭한 뒤에만 소리를 허용하므로, 시작 버튼에서 호출합니다
  function start() {
    if (context) { context.resume(); return; }
    context = new (window.AudioContext || window.webkitAudioContext)();
    master = context.createGain();
    master.gain.value = volume;
    master.connect(context.destination);

    noiseBuffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const samples = noiseBuffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    // 음악에 쓰는 메아리
    echo = context.createDelay(1);
    echo.delayTime.value = 0.42;
    const feedback = context.createGain();
    feedback.gain.value = 0.38;
    echo.connect(feedback).connect(echo);
    echo.connect(master);

    // 바다 소리: 잡음을 낮은 소리만 남겨 천천히 커졌다 작아지게 합니다
    const ocean = context.createBufferSource();
    ocean.buffer = noiseBuffer;
    ocean.loop = true;
    const lowpass = context.createBiquadFilter();
    lowpass.frequency.value = 420;
    const wave = context.createGain();
    wave.gain.value = 0.6;
    const slow = context.createOscillator();
    slow.frequency.value = 0.13;
    const slowDepth = context.createGain();
    slowDepth.gain.value = 0.35;
    slow.connect(slowDepth).connect(wave.gain);
    oceanGain = context.createGain();
    oceanGain.gain.value = 0;
    ocean.connect(lowpass).connect(wave).connect(oceanGain).connect(master);
    ocean.start();
    slow.start();
    nextMusicTime = context.currentTime + 2;
  }

  // 잡음으로 만드는 소리(발걸음, 블록 부수기)
  function noise(frequency, duration, gain, type = "lowpass", quality = 0.8) {
    if (!context) return;
    const source = context.createBufferSource();
    source.buffer = noiseBuffer;
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency * (0.9 + Math.random() * 0.2);
    filter.Q.value = quality;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(gain, context.currentTime);
    envelope.gain.exponentialRampToValueAtTime(0.001, context.currentTime + duration);
    source.connect(filter).connect(envelope).connect(master);
    source.start(context.currentTime, Math.random());
    source.stop(context.currentTime + duration);
  }

  // 음높이가 있는 소리
  function tone(from, to, duration, gain, type = "sine", delay = 0, output = master) {
    if (!context) return;
    const begin = context.currentTime + delay;
    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, begin);
    oscillator.frequency.exponentialRampToValueAtTime(to, begin + duration);
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.0001, begin);
    envelope.gain.exponentialRampToValueAtTime(gain, begin + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, begin + duration);
    oscillator.connect(envelope).connect(output);
    oscillator.start(begin);
    oscillator.stop(begin + duration + 0.02);
  }

  // 블록 재질마다 다른 소리. strength: 발걸음은 작게, 부수기는 크게
  function block(material, strength = 1) {
    if (material === "wood") { noise(700, 0.1, 0.35 * strength, "bandpass", 2); tone(190, 120, 0.08, 0.16 * strength, "triangle"); }
    else if (material === "grass") noise(900, 0.12, 0.3 * strength, "bandpass", 0.7);
    else if (material === "sand") noise(1900, 0.13, 0.2 * strength, "bandpass", 0.6);
    else if (material === "glass") { tone(1900, 1500, 0.12, 0.1 * strength, "triangle"); tone(2700, 2300, 0.09, 0.06 * strength); }
    else { noise(420, 0.09, 0.5 * strength); noise(2400, 0.03, 0.12 * strength, "highpass"); }
  }

  // 잔잔한 배경 음악: 몇 초마다 음 몇 개를 골라 연주합니다
  function updateAmbience(isNight, nearSea) {
    if (!context) return;
    oceanGain.gain.setTargetAtTime(nearSea * 0.16, context.currentTime, 1.2);
    if (context.currentTime < nextMusicTime) return;
    const scale = isNight ? [196, 233, 262, 294, 349] : [262, 294, 330, 392, 440, 523];
    let delay = 0;
    for (let i = 0; i < 3 + Math.floor(Math.random() * 4); i++) {
      const note = scale[Math.floor(Math.random() * scale.length)];
      tone(note, note, 1.8, 0.055, "triangle", delay, echo);
      delay += [0.42, 0.63, 0.84][Math.floor(Math.random() * 3)];
    }
    nextMusicTime = context.currentTime + delay + 5 + Math.random() * 7;
  }

  return {
    start, block, updateAmbience,
    pause: () => context?.suspend(),
    resume: () => context?.resume(),
    setVolume(value) { volume = value; if (master) master.gain.value = value; },
    jump: () => tone(210, 330, 0.1, 0.05, "triangle"),
    land: () => noise(260, 0.12, 0.4),
    // [NEW] 폭죽이 올라가는 소리와 터지는 소리. strength: 멀수록 작게
    fireworkLaunch: (strength) => { noise(1500, 0.8, 0.3 * strength, "bandpass", 0.6); tone(420, 1500, 0.7, 0.05 * strength); },
    fireworkBurst: (strength) => {
      noise(170, 0.7, 0.9 * strength);
      noise(900, 0.35, 0.3 * strength, "bandpass", 0.5);
      for (let i = 0; i < 7; i++) tone(1500 + Math.random() * 1500, 700, 0.05, 0.03 * strength, "square", 0.2 + Math.random() * 0.6); // 타닥거리는 소리
    },
    splash: () => noise(1100, 0.35, 0.22, "bandpass", 0.5),
    pickup: () => tone(620, 980, 0.09, 0.09, "triangle"),
    click: () => tone(520, 420, 0.05, 0.08, "square"),
    denied: () => tone(190, 130, 0.16, 0.1, "square"),
    craft: () => [392, 523, 659].forEach((note, i) => tone(note, note, 0.18, 0.1, "triangle", i * 0.07)),
    chime: () => [784, 988, 1319].forEach((note, i) => tone(note, note, 0.7, 0.08, "sine", i * 0.09, echo ?? master)),
    hurt: () => { tone(300, 110, 0.22, 0.2, "sawtooth"); noise(500, 0.12, 0.3); },
    swing: () => noise(1300, 0.09, 0.1, "bandpass"),
    hitMob: () => { noise(600, 0.1, 0.4); tone(150, 80, 0.14, 0.16, "square"); },
    groan: () => { tone(96, 68, 0.75, 0.09, "sawtooth"); tone(101, 74, 0.7, 0.07, "square"); },
    victory: () => [262, 330, 392, 523, 659, 784, 1047].forEach((note, i) => tone(note, note, 2.4, 0.1, "triangle", i * 0.22, echo)),
  };
})();
