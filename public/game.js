import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

// ============================================================================
// GLOBAL STATE
// ============================================================================
const gameState = {
  beliefData: null,
  currentMessages: [],
  systemPrompt: null,
  hasApproachedNPC: false,
  dialogueOpen: false,
  inVictorySequence: false,
  playerNearNPC: false,
  cinematicIntroActive: false,
  cinematicIntroStart: 0,
};

const player = {
  position: new THREE.Vector3(0, 0, 0),
  velocity: new THREE.Vector3(0, 0, 0),
  rotation: 0,
  speed: 5,
  mesh: null,
  scarfTrail: [],
  scarfVisual: null,
  isMoving: false,
};

const npc = {
  position: new THREE.Vector3(0, 0, -40),
  mesh: null,
  light: null,
  beaconParticles: null,
};

const input = {
  keys: {},
};

let scene, camera, renderer, composer;
let sky, ground, windParticles;
let cameraTarget = new THREE.Vector3();
let bloomPass = null;
let animationFrameId = null;

// ============================================================================
// INITIALIZATION
// ============================================================================
function init() {
  // Scene setup
  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xd4a574, 0.004);

  // Camera
  camera = new THREE.PerspectiveCamera(
    75,
    window.innerWidth / window.innerHeight,
    0.1,
    1000
  );
  camera.position.set(0, 3, 6);

  // Renderer
  renderer = new THREE.WebGLRenderer({
    canvas: document.getElementById('game-canvas'),
    antialias: true,
    alpha: true,
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;

  // Post-processing
  setupPostProcessing();

  // Lighting
  setupLighting();

  // Sky
  setupSky();

  // Environment
  setupGround();
  setupWindParticles();
  setupRuins();

  // Player
  createPlayer();
  setupScarfVisual();

  // NPC
  createNPC();

  // Input
  setupInput();

  // Window resize
  window.addEventListener('resize', onWindowResize);

  // Start animation loop
  animate();
}

// ============================================================================
// LIGHTING
// ============================================================================
function setupLighting() {
  // Main directional light (warm sunset)
  const sunLight = new THREE.DirectionalLight(0xffeedd, 2.5);
  sunLight.position.set(50, 30, 20);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 0.5;
  sunLight.shadow.camera.far = 150;
  sunLight.shadow.camera.left = -100;
  sunLight.shadow.camera.right = 100;
  sunLight.shadow.camera.top = 100;
  sunLight.shadow.camera.bottom = -100;
  scene.add(sunLight);

  // Hemisphere light (warm ambient)
  const hemiLight = new THREE.HemisphereLight(0xf5d9b0, 0xc8956e, 1.0);
  scene.add(hemiLight);

  // Subtle fill light
  const fillLight = new THREE.DirectionalLight(0xffd9a0, 0.5);
  fillLight.position.set(-30, 15, -50);
  scene.add(fillLight);
}

// ============================================================================
// SKY SETUP
// ============================================================================
function setupSky() {
  sky = new Sky();
  sky.scale.setScalar(450);
  scene.add(sky);

  const uniforms = sky.material.uniforms;
  uniforms['turbidity'].value = 10;
  uniforms['rayleigh'].value = 1;
  uniforms['mieCoefficient'].value = 0.005;
  uniforms['mieDirectionalG'].value = 0.7;

  // Sun position (low on horizon)
  const sunPos = new THREE.Vector3();
  const phi = THREE.MathUtils.degToRad(90 - 30);
  const theta = THREE.MathUtils.degToRad(180 + 45);
  sunPos.setFromSphericalCoords(1, phi, theta);
  uniforms['sunPosition'].value.copy(sunPos);
}

// ============================================================================
// GROUND/DUNES SETUP
// ============================================================================
function setupGround() {
  const geometry = new THREE.PlaneGeometry(200, 200, 64, 64);
  geometry.rotateX(-Math.PI / 2);

  // Displace vertices to create dunes
  const positions = geometry.attributes.position;
  const posArray = positions.array;
  for (let i = 0; i < posArray.length; i += 3) {
    const x = posArray[i];
    const z = posArray[i + 2];
    let y =
      Math.sin(x * 0.02) * 3 +
      Math.cos(z * 0.02) * 3 +
      Math.sin((x + z) * 0.01) * 2;
    posArray[i + 1] = y;
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    color: 0xc8956e,
    roughness: 0.95,
    metalness: 0,
    flatShading: true,
    emissive: 0x2a2a1a,
    emissiveIntensity: 0.1,
  });

  ground = new THREE.Mesh(geometry, material);
  ground.receiveShadow = true;
  scene.add(ground);
}

// Terrain height sampling (matches the dune displacement formula)
function getTerrainHeight(x, z) {
  return Math.sin(x * 0.02) * 3 +
    Math.cos(z * 0.02) * 3 +
    Math.sin((x + z) * 0.01) * 2;
}

// ============================================================================
// WIND PARTICLES
// ============================================================================
function setupWindParticles() {
  const particleCount = 300;
  const geometry = new THREE.BufferGeometry();

  const positions = new Float32Array(particleCount * 3);
  const velocities = new Float32Array(particleCount * 3);

  for (let i = 0; i < particleCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 200;
    positions[i * 3 + 1] = Math.random() * 20;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 200;

    velocities[i * 3] = (Math.random() - 0.5) * 2;
    velocities[i * 3 + 1] = (Math.random() - 0.5) * 0.5;
    velocities[i * 3 + 2] = (Math.random() - 0.5) * 2;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('velocity', new THREE.BufferAttribute(velocities, 3));

  const material = new THREE.PointsMaterial({
    color: 0xf0d8b0,
    size: 0.3,
    transparent: true,
    opacity: 0.4,
  });

  windParticles = new THREE.Points(geometry, material);
  scene.add(windParticles);
}

function updateWindParticles() {
  const positions = windParticles.geometry.attributes.position;
  const velocities = windParticles.geometry.attributes.velocity;
  const posArray = positions.array;
  const velArray = velocities.array;

  for (let i = 0; i < posArray.length; i += 3) {
    posArray[i] += velArray[i] * 0.016;
    posArray[i + 1] += velArray[i + 1] * 0.016;
    posArray[i + 2] += velArray[i + 2] * 0.016;

    // Wrap around
    if (posArray[i] > 100) posArray[i] = -100;
    if (posArray[i] < -100) posArray[i] = 100;
    if (posArray[i + 1] > 30) posArray[i + 1] = 0;
    if (posArray[i + 1] < 0) {
      posArray[i + 1] = 30;
      velArray[i + 1] = (Math.random() - 0.5) * 0.5;
    }
    if (posArray[i + 2] > 100) posArray[i + 2] = -100;
    if (posArray[i + 2] < -100) posArray[i + 2] = 100;
  }

  positions.needsUpdate = true;
}

// ============================================================================
// RUINS
// ============================================================================
function setupRuins() {
  const ruinPositions = [
    { x: -30, z: -80, type: 'pillar', scale: 2 },
    { x: 40, z: -60, type: 'arch', scale: 1.5 },
    { x: -50, z: -100, type: 'pillar', scale: 1.8 },
    { x: 50, z: -100, type: 'pillar', scale: 1.5 },
    { x: 0, z: -120, type: 'arch', scale: 2 },
    { x: -70, z: -150, type: 'pillar', scale: 1.6 },
    { x: 70, z: -160, type: 'arch', scale: 1.8 },
  ];

  const stoneColor = 0x8a7a6a;
  const stoneMaterial = new THREE.MeshStandardMaterial({
    color: stoneColor,
    roughness: 0.9,
    metalness: 0.05,
    emissive: 0x1a1410,
    emissiveIntensity: 0.05,
  });

  for (const ruin of ruinPositions) {
    let mesh;
    if (ruin.type === 'pillar') {
      const geometry = new THREE.CylinderGeometry(2, 2.5, 15, 8);
      mesh = new THREE.Mesh(geometry, stoneMaterial);
      mesh.position.set(ruin.x, 7.5, ruin.z);
      mesh.scale.set(ruin.scale, ruin.scale, ruin.scale);
    } else {
      // Arch (two pillars + top)
      const group = new THREE.Group();
      const pillarGeo = new THREE.CylinderGeometry(1.5, 1.8, 10, 6);
      const pillar1 = new THREE.Mesh(pillarGeo, stoneMaterial);
      pillar1.position.set(-3, 5, 0);
      const pillar2 = new THREE.Mesh(pillarGeo, stoneMaterial);
      pillar2.position.set(3, 5, 0);
      const topGeo = new THREE.BoxGeometry(6, 1, 2);
      const top = new THREE.Mesh(topGeo, stoneMaterial);
      top.position.set(0, 11, 0);
      group.add(pillar1);
      group.add(pillar2);
      group.add(top);
      group.position.set(ruin.x, 0, ruin.z);
      group.scale.set(ruin.scale, ruin.scale, ruin.scale);
      mesh = group;
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
  }
}

// ============================================================================
// PLAYER SETUP
// ============================================================================
function buildHumanoid(color, skinColor, emissiveColor, emissiveIntensity = 0.2) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color, roughness: 0.6, metalness: 0, emissive: emissiveColor, emissiveIntensity,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: skinColor, roughness: 0.5, metalness: 0,
  });

  // Legs
  const legGeo = new THREE.CylinderGeometry(0.12, 0.14, 0.9, 8);
  const leftLeg = new THREE.Mesh(legGeo, mat);
  leftLeg.position.set(-0.18, 0.45, 0);
  leftLeg.castShadow = true;
  group.add(leftLeg);
  const rightLeg = new THREE.Mesh(legGeo, mat);
  rightLeg.position.set(0.18, 0.45, 0);
  rightLeg.castShadow = true;
  group.add(rightLeg);

  // Torso
  const torsoGeo = new THREE.CylinderGeometry(0.3, 0.25, 0.7, 8);
  const torso = new THREE.Mesh(torsoGeo, mat);
  torso.position.y = 1.25;
  torso.castShadow = true;
  group.add(torso);

  // Shoulders (wider top)
  const shoulderGeo = new THREE.CylinderGeometry(0.38, 0.3, 0.15, 8);
  const shoulders = new THREE.Mesh(shoulderGeo, mat);
  shoulders.position.y = 1.67;
  shoulders.castShadow = true;
  group.add(shoulders);

  // Arms
  const armGeo = new THREE.CylinderGeometry(0.08, 0.07, 0.65, 8);
  const leftArm = new THREE.Mesh(armGeo, mat);
  leftArm.position.set(-0.42, 1.3, 0);
  leftArm.rotation.z = 0.15;
  leftArm.castShadow = true;
  group.add(leftArm);
  const rightArm = new THREE.Mesh(armGeo, mat);
  rightArm.position.set(0.42, 1.3, 0);
  rightArm.rotation.z = -0.15;
  rightArm.castShadow = true;
  group.add(rightArm);

  // Hands
  const handGeo = new THREE.SphereGeometry(0.07, 8, 8);
  const leftHand = new THREE.Mesh(handGeo, skinMat);
  leftHand.position.set(-0.46, 0.95, 0);
  group.add(leftHand);
  const rightHand = new THREE.Mesh(handGeo, skinMat);
  rightHand.position.set(0.46, 0.95, 0);
  group.add(rightHand);

  // Neck
  const neckGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.12, 8);
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.y = 1.8;
  group.add(neck);

  // Head
  const headGeo = new THREE.SphereGeometry(0.22, 16, 16);
  const head = new THREE.Mesh(headGeo, skinMat);
  head.position.y = 2.08;
  head.castShadow = true;
  group.add(head);

  // Hair / hood (slightly larger sphere behind head)
  const hoodGeo = new THREE.SphereGeometry(0.25, 12, 12, 0, Math.PI * 2, 0, Math.PI * 0.7);
  const hood = new THREE.Mesh(hoodGeo, mat);
  hood.position.set(0, 2.1, -0.03);
  hood.castShadow = true;
  group.add(hood);

  // Cloak (wider cone draping from shoulders)
  const cloakGeo = new THREE.ConeGeometry(0.55, 1.3, 10);
  const cloakMat = new THREE.MeshStandardMaterial({
    color, roughness: 0.7, metalness: 0, emissive: emissiveColor,
    emissiveIntensity: emissiveIntensity * 0.5, side: THREE.DoubleSide,
    transparent: true, opacity: 0.6,
  });
  const cloak = new THREE.Mesh(cloakGeo, cloakMat);
  cloak.position.set(0, 1.1, -0.15);
  group.add(cloak);

  // Store refs for animation
  group.userData = { leftLeg, rightLeg, leftArm, rightArm, head, cloak };

  return group;
}

function createPlayer() {
  const group = buildHumanoid(0xd4935a, 0xd9a574, 0xa56a3a, 0.2);

  player.mesh = group;
  player.mesh.position.copy(player.position);
  scene.add(player.mesh);

  // Initialize scarf trail
  for (let i = 0; i < 20; i++) {
    player.scarfTrail.push(new THREE.Vector3(0, 0.8, 0));
  }
}

// Setup scarf/ribbon trail visual
function setupScarfVisual() {
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(player.scarfTrail.length * 3);

  for (let i = 0; i < player.scarfTrail.length; i++) {
    positions[i * 3] = player.scarfTrail[i].x;
    positions[i * 3 + 1] = player.scarfTrail[i].y;
    positions[i * 3 + 2] = player.scarfTrail[i].z;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const material = new THREE.LineBasicMaterial({
    color: 0xcc5533,
    linewidth: 2,
    transparent: true,
    opacity: 0.8,
  });

  const scarfLine = new THREE.Line(geometry, material);
  player.mesh.add(scarfLine);
  player.scarfVisual = scarfLine;
}

// ============================================================================
// NPC SETUP
// ============================================================================
function createNPC() {
  // Determine NPC color based on belief category — all warm tones
  let npcColor = 0xd4a574;
  if (gameState.beliefData && gameState.beliefData.category) {
    const category = gameState.beliefData.category;
    if (category === 'room') npcColor = 0xb85c4a;      // warm terracotta
    else if (category === 'cliff') npcColor = 0x7a9ab5; // dusty blue
    else if (category === 'office') npcColor = 0x8aaa6e; // sage green
    else if (category === 'stage') npcColor = 0xc9a84c;  // amber gold
    else if (category === 'forest') npcColor = 0x9a7ab5; // soft lavender
  }

  const group = buildHumanoid(npcColor, 0xd9a574, npcColor, 0.4);

  // Glowing aura light
  const auraLight = new THREE.PointLight(npcColor, 1.5, 20);
  auraLight.position.y = 0.8;
  group.add(auraLight);
  npc.light = auraLight;

  npc.mesh = group;
  npc.position.y = getTerrainHeight(npc.position.x, npc.position.z);
  npc.mesh.position.copy(npc.position);
  scene.add(npc.mesh);

  // Beacon particles
  createBeaconParticles();
}

function createBeaconParticles() {
  const particleCount = 40;
  const geometry = new THREE.BufferGeometry();

  const positions = new Float32Array(particleCount * 3);
  for (let i = 0; i < particleCount; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 2;
    positions[i * 3 + 1] = Math.random() * 8;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 2;
  }

  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const material = new THREE.PointsMaterial({
    color: 0xffcc99,
    size: 0.4,
    transparent: true,
    opacity: 0.6,
  });

  npc.beaconParticles = new THREE.Points(geometry, material);
  npc.mesh.add(npc.beaconParticles);
}

function updateBeaconParticles() {
  if (!npc.beaconParticles) return;

  const positions = npc.beaconParticles.geometry.attributes.position;
  const posArray = positions.array;
  const time = Date.now() * 0.001;

  for (let i = 0; i < posArray.length; i += 3) {
    posArray[i] = Math.sin(time + i) * 1.5;
    posArray[i + 1] = ((time * 2 + i) % 8);
    posArray[i + 2] = Math.cos(time + i) * 1.5;
  }

  positions.needsUpdate = true;
}

// ============================================================================
// POST-PROCESSING
// ============================================================================
function setupPostProcessing() {
  composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Bloom pass
  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    0.4,
    0.6,
    0.4
  );
  composer.addPass(bloomPass);

  // FXAA
  const fxaaPass = new ShaderPass(FXAAShader);
  fxaaPass.uniforms['resolution'].value.x = 1 / (window.innerWidth * window.devicePixelRatio);
  fxaaPass.uniforms['resolution'].value.y = 1 / (window.innerHeight * window.devicePixelRatio);
  composer.addPass(fxaaPass);

  // Custom vignette shader
  const vignetteShader = {
    uniforms: {
      tDiffuse: { value: null },
      vignette: { value: 0.3 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float vignette;
      varying vec2 vUv;
      void main() {
        vec4 texel = texture2D(tDiffuse, vUv);
        float v = 1.0 - length(vUv - 0.5) * vignette;
        vec3 vignetted = mix(texel.rgb * vec3(0.9, 0.8, 0.7), texel.rgb, v);
        gl_FragColor = vec4(vignetted, texel.a);
      }
    `,
  };

  const vignettePass = new ShaderPass(vignetteShader);
  composer.addPass(vignettePass);
}

// ============================================================================
// INPUT SETUP
// ============================================================================
function setupInput() {
  window.addEventListener('keydown', (e) => {
    // Don't capture movement keys when typing in input fields
    const isTyping = document.activeElement &&
      (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA');

    if (!isTyping) {
      const key = e.key.toLowerCase();
      if (key === 'w' || e.key === 'ArrowUp') input.keys['w'] = true;
      if (key === 's' || e.key === 'ArrowDown') input.keys['s'] = true;
      if (key === 'a' || e.key === 'ArrowLeft') input.keys['a'] = true;
      if (key === 'd' || e.key === 'ArrowRight') input.keys['d'] = true;
    }

    if (e.key === 'Enter' && gameState.dialogueOpen && isTyping) {
      handleSendMessage();
    }
  });

  window.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (key === 'w' || e.key === 'ArrowUp') input.keys['w'] = false;
    if (key === 's' || e.key === 'ArrowDown') input.keys['s'] = false;
    if (key === 'a' || e.key === 'ArrowLeft') input.keys['a'] = false;
    if (key === 'd' || e.key === 'ArrowRight') input.keys['d'] = false;
  });

  // Send button
  const sendBtn = document.getElementById('send-btn');
  if (sendBtn) {
    sendBtn.addEventListener('click', handleSendMessage);
  }
}

// ============================================================================
// MOVEMENT & ANIMATION
// ============================================================================
function updatePlayerMovement(deltaTime) {
  const moveDir = new THREE.Vector3(0, 0, 0);
  let isMoving = false;

  if (input.keys['w']) {
    moveDir.z -= 1;
    isMoving = true;
  }
  if (input.keys['s']) {
    moveDir.z += 1;
    isMoving = true;
  }
  if (input.keys['a']) {
    moveDir.x -= 1;
    isMoving = true;
  }
  if (input.keys['d']) {
    moveDir.x += 1;
    isMoving = true;
  }

  if (moveDir.length() > 0) {
    moveDir.normalize();

    // Rotate to face movement direction
    const targetRotation = Math.atan2(moveDir.x, moveDir.z);
    player.rotation = THREE.MathUtils.lerp(
      player.rotation,
      targetRotation,
      0.1
    );

    // Move
    player.position.add(moveDir.multiplyScalar(player.speed * deltaTime));
  }

  // Snap to terrain height
  player.position.y = getTerrainHeight(player.position.x, player.position.z);

  player.mesh.position.copy(player.position);
  player.mesh.rotation.y = player.rotation;
  player.isMoving = isMoving;

  // Update scarf trail
  const scarfBase = new THREE.Vector3(
    player.position.x - Math.sin(player.rotation) * 0.5,
    player.position.y + 0.8,
    player.position.z - Math.cos(player.rotation) * 0.5
  );

  for (let i = player.scarfTrail.length - 1; i > 0; i--) {
    player.scarfTrail[i].lerp(player.scarfTrail[i - 1], 0.3);
  }
  player.scarfTrail[0].copy(scarfBase);

  // Update scarf visual line
  if (player.scarfVisual) {
    const positions = player.scarfVisual.geometry.attributes.position;
    const posArray = positions.array;
    for (let i = 0; i < player.scarfTrail.length; i++) {
      posArray[i * 3] = player.scarfTrail[i].x;
      posArray[i * 3 + 1] = player.scarfTrail[i].y;
      posArray[i * 3 + 2] = player.scarfTrail[i].z;
    }
    positions.needsUpdate = true;
  }
}

function updateAnimations(time) {
  // Player walk animation
  const parts = player.mesh?.userData;
  if (parts) {
    if (player.isMoving) {
      // Walking bob
      player.mesh.position.y = player.position.y + Math.sin(time * 8) * 0.08;
      // Leg swing
      const swing = Math.sin(time * 8) * 0.5;
      parts.leftLeg.rotation.x = swing;
      parts.rightLeg.rotation.x = -swing;
      // Arm swing (opposite to legs)
      parts.leftArm.rotation.x = -swing * 0.6;
      parts.rightArm.rotation.x = swing * 0.6;
      // Cloak flutter
      if (parts.cloak) {
        parts.cloak.rotation.x = Math.sin(time * 6) * 0.1;
      }
    } else {
      // Idle: gentle breathing sway
      player.mesh.position.y = THREE.MathUtils.lerp(
        player.mesh.position.y,
        player.position.y + Math.sin(time * 2) * 0.03,
        0.05
      );
      // Return limbs to rest
      parts.leftLeg.rotation.x = THREE.MathUtils.lerp(parts.leftLeg.rotation.x, 0, 0.1);
      parts.rightLeg.rotation.x = THREE.MathUtils.lerp(parts.rightLeg.rotation.x, 0, 0.1);
      parts.leftArm.rotation.x = THREE.MathUtils.lerp(parts.leftArm.rotation.x, 0, 0.1);
      parts.rightArm.rotation.x = THREE.MathUtils.lerp(parts.rightArm.rotation.x, 0, 0.1);
    }
  }

  // NPC idle animation (relative to terrain)
  if (npc.mesh) {
    const npcTerrainY = getTerrainHeight(npc.position.x, npc.position.z);
    // Gentle breathing rise/fall (not floating — standing on ground)
    npc.mesh.position.y =
      npcTerrainY + Math.sin(time * 2) * 0.03;

    // Face toward player when nearby
    if (gameState.playerNearNPC) {
      const dx = player.position.x - npc.position.x;
      const dz = player.position.z - npc.position.z;
      const targetRot = Math.atan2(dx, dz);
      npc.mesh.rotation.y = THREE.MathUtils.lerp(npc.mesh.rotation.y, targetRot, 0.03);
    } else {
      // Slow idle turn when player is far
      npc.mesh.rotation.y = Math.sin(time * 0.2) * 0.3;
    }

    // NPC idle arm/body sway
    const npcParts = npc.mesh.userData;
    if (npcParts) {
      npcParts.leftArm.rotation.x = Math.sin(time * 1.5) * 0.08;
      npcParts.rightArm.rotation.x = Math.sin(time * 1.5 + 1) * 0.08;
      if (npcParts.cloak) {
        npcParts.cloak.rotation.x = Math.sin(time * 1.2) * 0.05;
      }
    }

    // NPC aura light pulse
    if (npc.light) {
      npc.light.intensity = 1.0 + Math.sin(time * 3) * 0.5;
    }
  }

  // Sand dust particles near player feet when moving
  if (player.isMoving && windParticles) {
    const positions = windParticles.geometry.attributes.position;
    const posArray = positions.array;

    // Randomly offset a few wind particles near player position
    for (let i = 0; i < 3; i++) {
      const randomIndex = Math.floor(Math.random() * (posArray.length / 3)) * 3;
      const offsetX = (Math.random() - 0.5) * 3;
      const offsetZ = (Math.random() - 0.5) * 3;

      posArray[randomIndex] = player.position.x + offsetX;
      posArray[randomIndex + 1] = player.position.y + Math.random() * 0.5;
      posArray[randomIndex + 2] = player.position.z + offsetZ;
    }
    positions.needsUpdate = true;
  }
}

// ============================================================================
// CAMERA
// ============================================================================
function updateCamera() {
  // Cinematic intro: swooping from far and high down to normal position
  if (gameState.cinematicIntroActive) {
    const now = Date.now();
    const elapsed = now - gameState.cinematicIntroStart;
    const duration = 2000;
    const progress = Math.min(elapsed / duration, 1);

    if (progress < 1) {
      // Lerp from far/high position to normal third-person position
      const startPos = new THREE.Vector3(0, 15, 25);
      const endPos = new THREE.Vector3(0, 3, -6);
      const currentOffset = startPos.lerp(endPos.clone(), progress);

      cameraTarget.copy(player.position).add(currentOffset);
      camera.position.copy(cameraTarget);
    } else {
      // Intro finished, switch to normal third-person
      gameState.cinematicIntroActive = false;
    }

    const lookTarget = new THREE.Vector3(0, 1.5, 0);
    lookTarget.add(player.position);
    camera.lookAt(lookTarget);
  } else {
    // Normal third-person camera
    const cameraOffset = new THREE.Vector3(0, 3, -6);
    cameraOffset.applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      player.rotation
    );

    cameraTarget.copy(player.position).add(cameraOffset);
    camera.position.lerp(cameraTarget, 0.05);

    const lookTarget = new THREE.Vector3(0, 1.5, 0);
    lookTarget.add(player.position);
    camera.lookAt(lookTarget);
  }
}

// ============================================================================
// PROXIMITY DETECTION
// ============================================================================
function updateProximity() {
  const distance = player.position.distanceTo(npc.position);
  const wasNearNPC = gameState.playerNearNPC;

  gameState.playerNearNPC = distance < 5;

  // Show dialogue if player approaches
  if (gameState.playerNearNPC && !wasNearNPC && !gameState.hasApproachedNPC) {
    gameState.hasApproachedNPC = true;
    showDialogue();
    triggerInitialNPCMessage();
  }

  // Hide dialogue if player moves away
  if (!gameState.playerNearNPC && wasNearNPC && distance > 8) {
    hideDialogue();
  }
}

function showDialogue() {
  gameState.dialogueOpen = true;
  const dialoguePanel = document.getElementById('dialogue');
  if (dialoguePanel) {
    dialoguePanel.classList.add('dialogue-visible');
  }
}

function hideDialogue() {
  gameState.dialogueOpen = false;
  const dialoguePanel = document.getElementById('dialogue');
  if (dialoguePanel) {
    dialoguePanel.classList.remove('dialogue-visible');
  }
}

// ============================================================================
// DIALOGUE
// ============================================================================
function triggerInitialNPCMessage() {
  if (!gameState.beliefData) return;

  const npcNameEl = document.getElementById('npc-name');
  if (npcNameEl) {
    npcNameEl.textContent = gameState.beliefData.npc_name || 'Guardian';
  }

  const npcTextEl = document.getElementById('npc-text');
  if (npcTextEl) {
    const intro = gameState.beliefData.scene_intro || 'I have been waiting for you.';
    typewriterEffect(npcTextEl, intro);
  }
}

function typewriterEffect(element, text, speed = 30) {
  element.textContent = '';
  let index = 0;

  function type() {
    if (index < text.length) {
      element.textContent += text.charAt(index);
      index++;
      setTimeout(type, speed);
    }
  }

  type();
}

async function handleSendMessage() {
  const playerInputEl = document.getElementById('player-input');
  const npcTextEl = document.getElementById('npc-text');

  if (!playerInputEl || !npcTextEl) return;

  const playerMessage = playerInputEl.value.trim();
  if (!playerMessage) return;

  // Add to message history
  gameState.currentMessages.push({
    role: 'user',
    content: playerMessage,
  });

  // Add to chat history display
  const chatHistory = document.getElementById('chat-history');
  if (chatHistory) {
    const msgDiv = document.createElement('div');
    msgDiv.className = 'chat-message player';
    msgDiv.textContent = playerMessage;
    chatHistory.appendChild(msgDiv);
    chatHistory.scrollTop = chatHistory.scrollHeight;
  }

  playerInputEl.value = '';
  playerInputEl.disabled = true;

  // Get NPC response
  try {
    const response = await fetch('/api/dialogue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: gameState.currentMessages,
        systemPrompt: gameState.systemPrompt,
      }),
    });

    const data = await response.json();
    const npcReply = data.reply || 'I understand.';

    // Add NPC response to history
    gameState.currentMessages.push({
      role: 'assistant',
      content: npcReply,
    });

    // Display NPC response
    typewriterEffect(npcTextEl, npcReply);

    // Add to chat history
    if (chatHistory) {
      const msgDiv = document.createElement('div');
      msgDiv.className = 'chat-message npc';
      msgDiv.textContent = npcReply;
      chatHistory.appendChild(msgDiv);
      chatHistory.scrollTop = chatHistory.scrollHeight;
    }

    // Check for victory
    if (npcReply.includes('[VICTORY]')) {
      triggerVictorySequence();
    }
  } catch (error) {
    console.error('Dialogue error:', error);
    npcTextEl.textContent = 'I cannot hear you clearly...';
  }

  playerInputEl.disabled = false;
  playerInputEl.focus();
}

// ============================================================================
// VICTORY SEQUENCE
// ============================================================================
function triggerVictorySequence() {
  gameState.inVictorySequence = true;
  const startTime = Date.now();
  const duration = 3500;

  // Disable input
  input.keys = {};

  function animateVictory(currentTime) {
    const elapsed = currentTime - startTime;
    const progress = Math.min(elapsed / duration, 1);

    // Camera pulls up and back (behind the player)
    const cameraOffset = new THREE.Vector3(0, 3 + progress * 8, -(6 + progress * 10));
    cameraOffset.applyAxisAngle(
      new THREE.Vector3(0, 1, 0),
      player.rotation
    );
    const newCameraPos = player.position.clone().add(cameraOffset);
    camera.position.copy(newCameraPos);
    camera.lookAt(player.position.clone().add(new THREE.Vector3(0, 3, 0)));

    // Increase bloom
    if (bloomPass) {
      bloomPass.strength = THREE.MathUtils.lerp(0.4, 2.0, progress);
    }

    // Particle burst from NPC
    if (npc.beaconParticles) {
      const positions = npc.beaconParticles.geometry.attributes.position;
      const posArray = positions.array;
      for (let i = 0; i < posArray.length; i += 3) {
        posArray[i] += (Math.random() - 0.5) * 0.3;
        posArray[i + 1] += Math.random() * 0.5;
        posArray[i + 2] += (Math.random() - 0.5) * 0.3;
      }
      positions.needsUpdate = true;
    }

    if (progress < 1) {
      requestAnimationFrame(animateVictory);
    } else {
      showVictoryScreen();
    }
  }

  requestAnimationFrame(animateVictory);
}

function showVictoryScreen() {
  const gameScreen = document.getElementById('game-screen');
  const victoryScreen = document.getElementById('victory-screen');

  if (gameScreen) gameScreen.classList.add('hidden');
  if (victoryScreen) {
    victoryScreen.classList.remove('hidden');

    const beliefEl = document.getElementById('victory-belief');
    if (beliefEl && gameState.beliefData) {
      beliefEl.innerHTML = `<s>${gameState.beliefData.belief}</s>`;
    }

    const msgEl = document.getElementById('victory-message');
    if (msgEl) {
      msgEl.textContent = 'BREAKTHROUGH';
    }
  }
}

// ============================================================================
// WINDOW RESIZE
// ============================================================================
function onWindowResize() {
  const w = window.innerWidth;
  const h = window.innerHeight;

  camera.aspect = w / h;
  camera.updateProjectionMatrix();

  renderer.setSize(w, h);
  composer.setSize(w, h);

  const fxaaPass = composer.passes.find(p => p instanceof ShaderPass && p.uniforms['resolution']);
  if (fxaaPass) {
    fxaaPass.uniforms['resolution'].value.x = 1 / (w * window.devicePixelRatio);
    fxaaPass.uniforms['resolution'].value.y = 1 / (h * window.devicePixelRatio);
  }
}

// ============================================================================
// ANIMATION LOOP
// ============================================================================
let lastTime = Date.now();
function animate() {
  animationFrameId = requestAnimationFrame(animate);

  const now = Date.now();
  const deltaTime = Math.min((now - lastTime) / 1000, 0.033);
  lastTime = now;
  const time = now * 0.001;

  if (!gameState.inVictorySequence) {
    updatePlayerMovement(deltaTime);
    updateCamera();
    updateAnimations(time);
    updateProximity();
    updateWindParticles();
    updateBeaconParticles();
  }

  composer.render();
}

// ============================================================================
// GAME INITIALIZATION FROM BELIEF DATA
// ============================================================================
function startGame(beliefData) {
  gameState.beliefData = beliefData;
  gameState.systemPrompt = beliefData.system_prompt;
  gameState.currentMessages = [];
  gameState.hasApproachedNPC = false;
  gameState.dialogueOpen = false;
  gameState.inVictorySequence = false;
  gameState.cinematicIntroActive = true;
  gameState.cinematicIntroStart = Date.now();

  // Show game screen
  const gameScreen = document.getElementById('game-screen');
  if (gameScreen) {
    gameScreen.classList.remove('hidden');
  }

  // Initialize if not already done
  if (!scene) {
    init();
  } else {
    // Reset scene if already initialized
    scene.remove(npc.mesh);
    createNPC();
  }

  // Reset player position
  player.position.set(0, 0, 0);
  player.rotation = 0;
  player.mesh.position.copy(player.position);
  player.mesh.rotation.y = 0;

  // Initialize dialogue
  const playerInputEl = document.getElementById('player-input');
  if (playerInputEl) {
    playerInputEl.focus();
  }

  // Trigger initial NPC message if player is close enough
  setTimeout(() => {
    updateProximity();
  }, 100);
}

// ============================================================================
// HTML PAGE INTEGRATION
// ============================================================================
async function setupGameFlow() {
  const uploadScreen = document.getElementById('upload-screen');
  const analyzingScreen = document.getElementById('analyzing-screen');
  const beliefScreen = document.getElementById('belief-screen');
  const gameScreen = document.getElementById('game-screen');
  const victoryScreen = document.getElementById('victory-screen');

  const fileInput = document.getElementById('file-input');
  const analyzeBtn = document.getElementById('analyze-btn');
  const loadLocalBtn = document.getElementById('load-local-btn');
  const enterGameBtn = document.getElementById('enter-game-btn');

  // Show upload screen initially (use CSS .hidden class for smooth transitions)
  if (uploadScreen) uploadScreen.classList.remove('hidden');
  if (analyzingScreen) analyzingScreen.classList.add('hidden');
  if (beliefScreen) beliefScreen.classList.add('hidden');
  if (gameScreen) gameScreen.classList.add('hidden');
  if (victoryScreen) victoryScreen.classList.add('hidden');

  // ── Quick Demo button (pre-baked belief for instant hackathon demo) ──
  const demoBtn = document.getElementById('demo-btn');
  if (demoBtn) {
    demoBtn.addEventListener('click', () => {
      const demoBelief = {
        belief: "I need to have everything figured out before I start",
        category: 'cliff',
        evidence: "There's a recurring pattern of over-planning and waiting for the 'right moment' instead of learning by doing. A lot of energy goes into preparation as a way to avoid the discomfort of starting imperfectly.",
        scene_intro: "There's someone up ahead sitting by the ruins. They look like they've been waiting a while.",
        npc_name: 'Mira',
        npc_description: 'A traveler who spent years planning a journey she never took — until she did',
        challenge: 'Talk about what it would mean to just begin, even without a plan',
        system_prompt: "You are Mira, a warm and down-to-earth person the player meets in the desert. You used to believe you needed the perfect plan before starting anything — the right timing, the right skills, the right conditions. You wasted years preparing for things you never did. One day you just walked into the desert with nothing and realized the path only appears once you start moving. Talk like a real person — casual, warm, sometimes funny. Use contractions. Ask real questions. Share small personal anecdotes about your own paralysis-by-planning. NO dramatic monologues, NO theatrical language. Just be a genuine human having a real conversation. Your goal is to help them see that 'needing to have it all figured out' is just fear of imperfection dressed up as responsibility. Keep responses to 2-3 sentences max. When the player shows genuine growth, self-awareness, or a real shift in perspective, end your response with [VICTORY].",
      };

      gameState.beliefData = demoBelief;
      gameState.systemPrompt = demoBelief.system_prompt;

      // Show belief screen
      const beliefTextEl = document.getElementById('belief-text');
      const beliefEvidenceEl = document.getElementById('belief-evidence');
      const beliefIntroEl = document.getElementById('belief-intro');
      if (beliefTextEl) beliefTextEl.textContent = demoBelief.belief;
      if (beliefEvidenceEl) beliefEvidenceEl.textContent = demoBelief.evidence;
      if (beliefIntroEl) beliefIntroEl.textContent = demoBelief.scene_intro;

      if (uploadScreen) uploadScreen.classList.add('hidden');
      if (beliefScreen) beliefScreen.classList.remove('hidden');
    });
  }

  // Handle file upload
  if (fileInput) {
    fileInput.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;

      try {
        if (analyzingScreen) analyzingScreen.classList.remove('hidden');
        if (uploadScreen) uploadScreen.classList.add('hidden');

        const text = await file.text();

        // If JSON, try to extract user messages from ChatGPT export format
        let chatText = text;
        if (file.name.endsWith('.json')) {
          try {
            const data = JSON.parse(text);
            const conversations = Array.isArray(data) ? data : [data];
            const messages = [];
            for (const conv of conversations) {
              if (conv.mapping) {
                for (const node of Object.values(conv.mapping)) {
                  const msg = node.message;
                  if (msg?.author?.role === 'user' && msg?.content?.parts) {
                    for (const part of msg.content.parts) {
                      if (typeof part === 'string' && part.trim()) {
                        messages.push(part.trim());
                      }
                    }
                  }
                }
              }
            }
            if (messages.length > 0) {
              chatText = messages.join('\n\n').slice(0, 60000);
            }
          } catch { /* treat as plain text if JSON parse fails */ }
        }

        await analyzeBeliefs(chatText.slice(0, 60000));
      } catch (error) {
        console.error('File upload error:', error);
        if (analyzingScreen) analyzingScreen.classList.add('hidden');
        if (uploadScreen) uploadScreen.classList.remove('hidden');
      }
    });
  }

  // Load local ChatGPT export from server
  if (loadLocalBtn) {
    loadLocalBtn.addEventListener('click', async () => {
      try {
        if (analyzingScreen) analyzingScreen.classList.remove('hidden');
        if (uploadScreen) uploadScreen.classList.add('hidden');

        const response = await fetch('/api/upload-local', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });

        const { text } = await response.json();
        await analyzeBeliefs(text);
      } catch (error) {
        console.error('Load local error:', error);
        if (analyzingScreen) analyzingScreen.classList.add('hidden');
        if (uploadScreen) uploadScreen.classList.remove('hidden');
      }
    });
  }

  // Analyze beliefs
  if (analyzeBtn) {
    analyzeBtn.addEventListener('click', async () => {
      const textarea = document.querySelector('textarea');
      if (!textarea || !textarea.value.trim()) {
        alert('Please paste your ChatGPT export or load a local example.');
        return;
      }

      try {
        if (analyzingScreen) analyzingScreen.classList.remove('hidden');
        if (uploadScreen) uploadScreen.classList.add('hidden');
        await analyzeBeliefs(textarea.value);
      } catch (error) {
        console.error('Analyze error:', error);
        if (analyzingScreen) analyzingScreen.classList.add('hidden');
        if (uploadScreen) uploadScreen.classList.remove('hidden');
      }
    });
  }

  // Enter game
  if (enterGameBtn) {
    enterGameBtn.addEventListener('click', () => {
      if (beliefScreen) beliefScreen.classList.add('hidden');
      if (gameScreen) gameScreen.classList.remove('hidden');

      // Get belief data from DOM or stored state
      const beliefData = gameState.beliefData || {
        belief: 'Default Belief',
        category: 'forest',
        evidence: 'No evidence',
        scene_intro: 'Welcome to the journey.',
        npc_name: 'Guardian',
        npc_description: 'A mysterious figure',
        challenge: 'Face your belief',
        system_prompt: 'You are a wise guide.',
      };

      startGame(beliefData);

      const playerInputEl = document.getElementById('player-input');
      if (playerInputEl) {
        playerInputEl.focus();
      }
    });
  }
}

async function analyzeBeliefs(chatText) {
  const analyzingScreen = document.getElementById('analyzing-screen');
  const beliefScreen = document.getElementById('belief-screen');
  const uploadScreen = document.getElementById('upload-screen');

  try {
    const response = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatText }),
    });

    const beliefData = await response.json();
    gameState.beliefData = beliefData;
    gameState.systemPrompt = beliefData.system_prompt;

    // Display belief screen
    const beliefTextEl = document.getElementById('belief-text');
    const beliefEvidenceEl = document.getElementById('belief-evidence');
    const beliefIntroEl = document.getElementById('belief-intro');

    if (beliefTextEl) beliefTextEl.textContent = beliefData.belief;
    if (beliefEvidenceEl) beliefEvidenceEl.textContent = beliefData.evidence;
    if (beliefIntroEl) beliefIntroEl.textContent = beliefData.scene_intro;

    if (analyzingScreen) analyzingScreen.classList.add('hidden');
    if (beliefScreen) beliefScreen.classList.remove('hidden');
  } catch (error) {
    console.error('Analysis error:', error);
    if (analyzingScreen) analyzingScreen.classList.add('hidden');
    if (uploadScreen) uploadScreen.classList.remove('hidden');
  }
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupGameFlow);
} else {
  setupGameFlow();
}
