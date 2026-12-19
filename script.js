document.addEventListener("DOMContentLoaded", () => {
  const cluster = document.querySelector("#cube-cluster");
  const particleLayer = document.querySelector("#cube-particles");

  if (!cluster || !particleLayer) {
    console.warn("Vyntrix 3D cube scene elements are missing.");
    return;
  }

  cluster.replaceChildren();
  particleLayer.replaceChildren();

  const cubePositions = [
    [0, -58, 0],
    [-29, 0, 0],
    [29, 0, 0],
    [-29, 58, -29],
    [29, 58, -29],
    [-29, 58, 29],
    [29, 58, 29],
  ];
  const faces = ["front", "back", "right", "left", "top", "bottom"];

  cubePositions.forEach(([x, y, z], index) => {
    const cube = document.createElement("span");
    cube.className = "cube";
    cube.style.transform = `translate3d(${x}px, ${y}px, ${z}px)`;
    cube.setAttribute("aria-hidden", "true");
    cube.dataset.cube = String(index);

    faces.forEach((face) => {
      const side = document.createElement("span");
      side.className = `cube-face ${face}`;
      cube.appendChild(side);
    });

    cluster.appendChild(cube);
  });

  const orbitSettings = [
    { width: 310, height: 112, tilt: "-18deg", duration: "12s" },
    { width: 350, height: 145, tilt: "22deg", duration: "16s" },
    { width: 270, height: 175, tilt: "65deg", duration: "19s" },
    { width: 330, height: 95, tilt: "42deg", duration: "14s" },
    { width: 250, height: 135, tilt: "-52deg", duration: "17s" },
  ];

  orbitSettings.forEach((settings, orbitIndex) => {
    const orbit = document.createElement("div");
    orbit.className = "cube-particle-orbit";
    orbit.setAttribute("aria-hidden", "true");
    orbit.style.setProperty("--orbit-width", `${settings.width}px`);
    orbit.style.setProperty("--orbit-height", `${settings.height}px`);
    orbit.style.setProperty("--orbit-tilt", settings.tilt);
    orbit.style.setProperty("--orbit-duration", settings.duration);
    orbit.style.setProperty("--orbit-delay", `${-orbitIndex * 2.3}s`);

    for (let i = 0; i < 6; i++) {
      const particle = document.createElement("span");
      const angle = (i / 6) * Math.PI * 2;
      const size = 1.5 + ((i + orbitIndex) % 3) * 0.8;

      particle.className = "cube-particle";
      particle.style.setProperty("--particle-size", `${size}px`);
      particle.style.setProperty(
        "--twinkle-duration",
        `${1.6 + ((i + orbitIndex) % 4) * 0.55}s`,
      );
      particle.style.setProperty(
        "--twinkle-delay",
        `${-(i * 0.43 + orbitIndex * 0.27)}s`,
      );
      particle.style.left = `${50 + Math.cos(angle) * 45}%`;
      particle.style.top = `${50 + Math.sin(angle) * 45}%`;
      particle.style.transform = "translate(-50%, -50%)";
      orbit.appendChild(particle);
    }

    particleLayer.appendChild(orbit);
  });
});

const menuToggle = document.querySelector(".menu-toggle");
const primaryNav = document.querySelector(".primary-nav");

menuToggle.addEventListener("click", () => {
  const isExpanded = menuToggle.getAttribute("aria-expanded") === "true";
  menuToggle.setAttribute("aria-expanded", String(!isExpanded));
  primaryNav.classList.toggle("is-open", !isExpanded);
});

primaryNav.addEventListener("click", (event) => {
  if (event.target instanceof HTMLAnchorElement) {
    menuToggle.setAttribute("aria-expanded", "false");
    primaryNav.classList.remove("is-open");
  }
});

document.querySelector("#year").textContent = String(new Date().getFullYear());
