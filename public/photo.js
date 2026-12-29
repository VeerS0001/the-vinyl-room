// The cover, taken out of its sleeve by hand: held up to be looked at, then turned over to read the back.
// The hand holds one corner and turns about its own arm, as a wrist does, so the square lands square again.
import * as THREE from "three";
import { ease } from "./stage.js";
import { backOf } from "./photo-back.js";

const SIZE = 3.128, THICK = 0.03;
// Where the sleeve stands in each photograph (metres and degrees, as in scene/room.py)
const STANDS = { wide: { at: [-0.375, 0.165, 0], turn: 6, lean: 9 }, tall: { at: [-0.058, 0.345, 0.150], turn: 0, lean: 8 } };
const CORNER = new THREE.Vector3(1, -1, 0).normalize();
const rad = THREE.MathUtils.degToRad;

export function createPhoto({ stage, room }) {
  const { hand, camera, tween, glide } = stage;
  const card = new THREE.Group(), matt = { roughness: 0.62, envMapIntensity: 0.5, toneMapped: false };
  const front = new THREE.MeshStandardMaterial(matt), back = new THREE.MeshStandardMaterial({ ...matt, roughness: 0.85 });
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(SIZE, SIZE, THICK), new THREE.MeshStandardMaterial({ color: "#cfc3ae", roughness: 0.9 }));
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), front), words = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), back);
  picture.position.z = THICK / 2 + 0.002;
  words.position.z = -THICK / 2 - 0.002;
  words.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1)));
  sheet.castShadow = true;
  for (const part of [sheet, picture, words]) part.receiveShadow = true;
  card.add(sheet, picture, words);
  card.visible = false;
  stage.scene.add(card);
  // The light overhead follows it up and falls across it from one side, so the fingers throw a shadow on the card
  const { above } = stage, near = new THREE.Vector3(), rest = { position: new THREE.Vector3(), target: new THREE.Vector3(), level: 0 };

  const home = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() }, shown = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const offset = new THREE.Matrix4(), flip = new THREE.Quaternion();
  let layout = "wide", view = null, turned = 0, bright = 40, letGo = null, held = false;
  const compose = ({ position, quaternion }) => new THREE.Matrix4().compose(position, quaternion, new THREE.Vector3(1, 1, 1));

  /** How the hand sits on that corner: the way it sits on a record's edge, fingers behind and thumb in front. */
  function takeHold() {
    const rim = 0.16, inverse = stage.poses.grip.quaternion.clone().invert(), local = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(inverse);
    const z = local(Math.sin(rim), 0, Math.cos(rim)), y = local(0, 1, 0), x = y.clone().cross(z), held = local(0, -0.513, 0.057); // the card is a little thicker than a record
    const inHand = new THREE.Matrix4().makeBasis(x, y, z).setPosition(held);
    const Y = new THREE.Vector3(0, 0, -1), X = Y.clone().cross(CORNER);
    const onCard = new THREE.Matrix4().makeBasis(X, Y, CORNER).setPosition(CORNER.clone().multiplyScalar(SIZE * Math.SQRT1_2 - 0.16));
    offset.copy(onCard).multiply(inHand.invert());
  }
  const handAt = (pose) => {
    const position = new THREE.Vector3(), quaternion = new THREE.Quaternion();
    compose(pose).multiply(offset).decompose(position, quaternion, new THREE.Vector3());
    return { position, quaternion };
  };
  function follow() {
    const at = handAt(card);
    hand.group.position.copy(at.position); hand.group.quaternion.copy(at.quaternion);
  }

  function setView(next) {
    view = next; layout = next.layout;
    const { at: [x, y, z], turn, lean } = STANDS[layout] || STANDS.wide;
    const root = compose({ position: new THREE.Vector3(x * 10, z * 10, -y * 10), quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rad(turn)) });
    root.multiply(compose({ position: new THREE.Vector3(0, 0.165, 0.15), quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -rad(lean)) }));
    root.multiply(new THREE.Matrix4().makeTranslation(0, SIZE / 2, THICK));
    root.decompose(home.position, home.quaternion, new THREE.Vector3());
    // Held up in the middle of the screen, as large as fits
    const [width, height] = stage.size, tall = layout === "tall", span = Math.min(height * (tall ? 0.48 : 0.60), width * (tall ? 0.80 : 0.5));
    const spot = (px, py) => new THREE.Vector3(px * 2 - 1, 1 - py * 2, 0.5).unproject(camera).sub(camera.position).normalize();
    const middle = spot(0.5, tall ? 0.42 : 0.44), right = spot(0.5 + 0.1, tall ? 0.42 : 0.44);
    const reach = SIZE / span * width * 0.1 / Math.tan(middle.angleTo(right));
    shown.position.copy(camera.position).addScaledVector(middle, reach);
    // Square to the eye there, wherever in the picture that is
    shown.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(camera.position, shown.position, new THREE.Vector3(0, 1, 0)));
    near.copy(shown.position).addScaledVector(middle, -reach * 0.42).add(new THREE.Vector3(-reach * 0.34, reach * 0.40, 0));
    bright = 2.35 * near.distanceToSquared(shown.position);
    rest.position.copy(above.position); rest.target.copy(above.target.position);
    if (held) pose(1, turned);
  }
  const from = new THREE.Quaternion();
  /** out: 0 in its sleeve, 1 held up. over: 0 the front, 1 the back. */
  function pose(out, over) {
    turned = over;
    card.position.lerpVectors(home.position, shown.position, out);
    card.position.addScaledVector(camera.getWorldDirection(new THREE.Vector3()), -Math.sin(out * Math.PI) * 0.5);
    from.slerpQuaternions(home.quaternion, shown.quaternion, out);
    card.quaternion.copy(from).multiply(flip.setFromAxisAngle(CORNER, -Math.PI * over));
    above.position.lerpVectors(rest.position, near, out);
    above.target.position.lerpVectors(rest.target, shown.position, out);
    above.intensity = rest.level + (bright - rest.level) * out;
    follow();
  }
  const texture = (material, source) => {
    const map = new THREE.CanvasTexture(source);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    material.map?.dispose();
    material.map = map; material.needsUpdate = true;
  };

  return {
    setView,
    get held() { return held; },
    /** Picks it up, shows it, turns it over, and waits. Resolves once it's back in its sleeve. */
    async show(details, { smooth = true, onTurned = () => {}, onBack = () => {} } = {}) {
      const s = (seconds) => (smooth ? seconds : 0.01);
      const until = new Promise((done) => { letGo = done; });
      texture(front, room.front);
      texture(back, backOf(details, room.front));
      takeHold();
      rest.level = above.intensity;
      stage.shade(false);
      hand.group.visible = true;
      stage.record.visible = false;
      hand.setGrip(0);
      const grip = handAt(home), aside = (x, y, z) => ({ position: grip.position.clone().add(new THREE.Vector3(x, y, z)), quaternion: grip.quaternion });
      const hover = aside(0.75, -0.55, 0.9), away = aside(8.4, -6.6, 7);
      hand.group.position.copy(away.position); hand.group.quaternion.copy(away.quaternion);
      try {
        await glide([hover, grip], s(1.0), { curve: ease.reach, during: (t) => hand.setGrip(ease.soft(Math.min(1, Math.max(0, (t - 0.68) / 0.32)))) });
        pose(0, 0);
        card.visible = true;
        room.setTaken(1);
        held = true;
        await tween(s(1.05), (t) => pose(t, 0));
        await Promise.race([stage.wait(s(0.55)), until]);
        if (letGo) await tween(s(0.95), (t) => pose(1, t));
        onTurned();
        await until;
        onBack();
        const over = turned;
        await tween(s(1.15), (t) => pose(1 - t, over * (1 - Math.min(1, t * 1.35))));
        held = false;
        card.visible = false;
        room.setTaken(0);
        await tween(s(0.2), (t) => hand.setGrip(1 - t), ease.soft);
        await glide([hover, away], s(0.85), { curve: ease.leave });
      } finally {
        held = false; letGo = null;
        card.visible = false;
        above.position.copy(rest.position); above.target.position.copy(rest.target); above.intensity = rest.level;
        room.setTaken(0);
        hand.group.visible = false;
        stage.shade(true);
      }
    },
    /** Prints the back again, when more is known. */
    reprint(details) { if (letGo) texture(back, backOf(details, room.front)); },
    /** Puts it back; harmless if it isn't out. */
    putBack() { const done = letGo; letGo = null; done?.(); }
  };
}
