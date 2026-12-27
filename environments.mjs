export const environments = {
  canyon: {
    sky: ["#25223d", "#553551", "#a85761", "#f18c6b"],
    moon: { x: .74, y: .32, size: .274, colors: ["#ffdc95", "#ffb478", "#e67668"], glow: ["#ffc37a9c", "#ff986152", "#ff986100"], bands: "#b95e722d" },
    mountains: ["#9d5465", "#633b54", "#34283e"], relief: 1,
    roads: [
      { dirt: "#48303b", gravel: "#694351", road: "#2b2535", curb: "#e88868" },
      { dirt: "#4b323e", gravel: "#714a53", road: "#30293a", curb: "#563e50" },
    ],
    edge: "#a08386", center: "#d5a78c", posts: ["#ffc58a", "#fc8f6e"],
    rocks: ["#694450", "#352739", "#936057"],
  },
  forest: {
    sky: ["#0f2030", "#233641", "#466764", "#87a497"],
    moon: { x: .73, y: .205, size: .117, colors: ["#feefbb", "#dcddbb", "#a8bbb3"], glow: ["#d3efbf7a", "#87ad9360", "#87ad9300"], bands: "#657d7860" },
    mountains: ["#4c7471", "#2f5158", "#1d3844"], relief: 1.13,
    roads: [
      { dirt: "#263c42", gravel: "#3d5150", road: "#242d3a", curb: "#b49a7e" },
      { dirt: "#283f44", gravel: "#435652", road: "#293440", curb: "#536969" },
    ],
    edge: "#93a39a", center: "#ddd09d", posts: ["#f1e2a8", "#d9ac8a"],
    rocks: ["#4e625d", "#22353d", "#6a7f69"],
  },
  salt: {
    sky: ["#191d40", "#3b3e69", "#777ba3", "#a2aacc"],
    moon: { x: .76, y: .27, size: .21, colors: ["#e8f7ff", "#c5e0f6", "#a2c2e9"], glow: ["#d1eaff86", "#9baaef59", "#9baaef00"], bands: "#7593c244" },
    mountains: ["#737aa1", "#566584", "#3f516c"], relief: .37,
    roads: [
      { dirt: "#52596f", gravel: "#7d7895", road: "#2e354e", curb: "#b5d8e5" },
      { dirt: "#565d75", gravel: "#86819e", road: "#353b54", curb: "#676b8d" },
    ],
    edge: "#a4acc3", center: "#d1e2ec", posts: ["#d7f0ff", "#b8c5f8"],
    rocks: ["#747591", "#474d66", "#9f9cb5"],
  },
  port: {
    sky: ["#141526", "#302844", "#583957", "#93516d"],
    moon: { x: .79, y: .22, size: .095, colors: ["#fff1c8", "#ebd2c2", "#b799ba"], glow: ["#ffdeb273", "#cca4d349", "#cca4d300"], bands: "#a7789b3a" },
    mountains: ["#77526b", "#563d58", "#373245"], relief: .30,
    roads: [
      { dirt: "#39364a", gravel: "#61546b", road: "#262638", curb: "#e5a89a" },
      { dirt: "#3d384d", gravel: "#68596c", road: "#2b2a3e", curb: "#63536f" },
    ],
    edge: "#c5a5b7", center: "#f1d4b8", posts: ["#fac595", "#8ce3d8"],
    rocks: ["#65516a", "#29283d", "#8d647f"],
  },
  airfield: {
    sky: ["#253345", "#506177", "#a2a3ae", "#ddbeab"],
    moon: { x: .73, y: .26, size: .15, colors: ["#fff4d6", "#eacfa9", "#c2af9c"], glow: ["#ffe1b27a", "#d8baa43c", "#a9a2ad00"], bands: "#ac9b9d26" },
    mountains: ["#8e9995", "#667d76", "#536963"], relief: .15,
    roads: [
      { dirt: "#485a45", gravel: "#737165", road: "#30353e", curb: "#d55956" },
      { dirt: "#4c5f49", gravel: "#7b7869", road: "#343941", curb: "#dfdcd2" },
    ],
    edge: "#d5d8d6", center: "#bbbfc2", posts: ["#e5e5d6", "#b8d5cf"],
    rocks: ["#527256", "#384e3a", "#6e8062"],
  },
};

environments.monaco = {
  ...environments.port,
  sky: ["#242637", "#483d57", "#8e657b", "#dfad94"],
  mountains: ["#a37d8a", "#69556a", "#50465e"],
  buildings: ["#b58c86", "#aa9c93", "#c2a38d", "#797486"],
  relief: .45,
};

environments.baku = {
  ...environments.port,
  sky: ["#242939", "#544759", "#ae786b", "#e6b487"],
  mountains: ["#aa827e", "#7f6268", "#5b4955"],
  buildings: ["#ba9978", "#9c7d68", "#c3ab8d", "#847988"],
  relief: .22,
};
