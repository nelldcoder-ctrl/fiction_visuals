/*
  EDITABLE SAMPLE STORY
  - Put transparent character PNGs in assets/characters/.
  - Put backgrounds in assets/backgrounds/.
  - Reaching the bottom of any scene or an { end: true } step opens the Finish screen cleanly.
*/
window.DEFAULT_PROJECT = {
  title: "FictionVisuals",
  start: "start",
  exitUrl: "",
  characters: {
    mina: {
      name: "Mina",
      color: "#d9731f",
      sprites: {
        normal: "assets/characters/mina_normal.png",
        happy: "assets/characters/mina_happy.png",
        sad: "assets/characters/mina_sad.png"
      }
    },
    ren: {
      name: "Ren",
      color: "#2f8f83",
      sprites: {
        normal: "assets/characters/ren_normal.png",
        smile: "assets/characters/ren_smile.png"
      }
    }
  },
  audio: {},
  backgrounds: {
    rooftop: "url(assets/backgrounds/rooftop.jpg) center / cover, linear-gradient(180deg,#1d4ed8,#0c1d37)",
    stage: "url(assets/backgrounds/stage.jpg) center / cover, linear-gradient(180deg,#3a1d0a,#9a4a14 55%,#f2a04a)",
    black: "#120a05"
  },
  scenes: {
    start: [
      { bg: "rooftop" },
      { say: "", text: "Clear blue skies above the school rooftop. The stage event is tomorrow." },
      { show: "mina", at: "left", sprite: "normal" },
      { say: "mina", text: "Ren! You made it. I wasn't sure you'd come." },
      { show: "ren", at: "right", sprite: "normal", flip: true },
      { say: "ren", text: "You said it was important. So, what's the plan?" },
      { say: "mina", sprite: "happy", text: "We perform on the main stage. Just the two of us." },
      { shake: true },
      { say: "ren", sprite: "smile", text: "...Seriously? That's the most reckless thing I've ever heard." },
      { say: "mina", text: "So? Are you in?" },
      { choice: [
        { text: "I'm in. Let's do it.", goto: "yes", set: "brave" },
        { text: "I need more time to think.", goto: "think" }
      ] }
    ],
    yes: [
      { if: "brave", goto: "yes_brave" },
      { say: "ren", sprite: "smile", text: "I'm in. Let's make it unforgettable." },
      { say: "mina", sprite: "happy", text: "That's the answer I wanted!" },
      { bg: "stage" },
      { hide: "mina" },
      { hide: "ren" },
      { say: "", text: "Blue spotlights rose, and the next chapter began." },
      { end: true }
    ],
    yes_brave: [
      { say: "mina", sprite: "happy", text: "You said yes without a second thought. I like that about you." },
      { goto: "yes_end" }
    ],
    yes_end: [
      { bg: "stage" },
      { say: "", text: "Blue spotlights rose, and the next chapter began." },
      { end: true }
    ],
    think: [
      { say: "mina", sprite: "sad", text: "Take your time... I'll be waiting near the stage doors." },
      { say: "ren", text: "I won't keep you waiting long." },
      { end: true }
    ]
  }
};
