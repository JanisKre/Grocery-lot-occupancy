/**
 * Reads Mapbox Vector Tiles (specification 2.1), as far as the app needs
 * them: the features of named layers with their tags and geometry, in the
 * tile's own units. The bytes come from the network, so every length is
 * checked against the end of the data and anything malformed throws.
 */

export type TilePoint = [x: number, y: number];

export interface TileFeature {
  type: "point" | "line" | "polygon";
  tags: Record<string, string | number | boolean>;
  /** Points: one part each. Polygons: closed rings, holes after their outer. */
  parts: TilePoint[][];
}

export interface TileLayer {
  name: string;
  /** Units along one side of the tile. */
  extent: number;
  features: TileFeature[];
}

const malformed = (what: string): Error =>
  new Error(`Malformed vector tile: ${what}`);

/** Protocol buffer wire format, reading forwards. */
class Reader {
  private readonly view: DataView;
  private at = 0;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get done(): boolean {
    return this.at >= this.bytes.length;
  }

  varint(): number {
    let value = 0;
    let scale = 1;
    for (let i = 0; i < 10; i++) {
      if (this.done) throw malformed("it ends within a number");
      const byte = this.bytes[this.at++];
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
      scale *= 128;
    }
    throw malformed("a number is too long");
  }

  private take(length: number): number {
    const from = this.at;
    if (length > this.bytes.length - from)
      throw malformed("a field is longer than the data");
    this.at += length;
    return from;
  }

  block(): Uint8Array {
    const length = this.varint();
    const from = this.take(length);
    return this.bytes.subarray(from, from + length);
  }

  text(): string {
    return new TextDecoder().decode(this.block());
  }

  float(): number {
    return this.view.getFloat32(this.take(4), true);
  }

  double(): number {
    return this.view.getFloat64(this.take(8), true);
  }

  /** Calls `read` for every field; what it does not take is passed over. */
  fields(read: (field: number) => boolean): void {
    while (!this.done) {
      const key = this.varint();
      if (read(Math.floor(key / 8))) continue;
      const wire = key % 8;
      if (wire === 0) this.varint();
      else if (wire === 1) this.take(8);
      else if (wire === 2) this.block();
      else if (wire === 5) this.take(4);
      else throw malformed(`unknown wire type ${wire}`);
    }
  }
}

function varints(block: Uint8Array): number[] {
  const reader = new Reader(block);
  const out: number[] = [];
  while (!reader.done) out.push(reader.varint());
  return out;
}

const zigzag = (n: number): number => (n % 2 === 0 ? n / 2 : -(n + 1) / 2);

function readValue(block: Uint8Array): string | number | boolean {
  let value: string | number | boolean = "";
  const reader = new Reader(block);
  reader.fields((field) => {
    if (field === 1) value = reader.text();
    else if (field === 2) value = reader.float();
    else if (field === 3) value = reader.double();
    else if (field === 4 || field === 5) value = reader.varint();
    else if (field === 6) value = zigzag(reader.varint());
    else if (field === 7) value = reader.varint() !== 0;
    else return false;
    return true;
  });
  return value;
}

const TYPES = { 1: "point", 2: "line", 3: "polygon" } as const;
const MOVE_TO = 1;
const LINE_TO = 2;
const CLOSE_PATH = 7;

function readGeometry(
  commands: readonly number[],
  type: TileFeature["type"],
): TilePoint[][] {
  const parts: TilePoint[][] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < commands.length;) {
    const command = commands[i] % 8;
    const count = Math.floor(commands[i++] / 8);
    if (command === CLOSE_PATH) {
      const ring = parts.at(-1);
      if (ring?.[0]) ring.push([...ring[0]]);
      continue;
    }
    if (command !== MOVE_TO && command !== LINE_TO)
      throw malformed(`unknown command ${command}`);
    if (count * 2 > commands.length - i) throw malformed("points are missing");
    for (let n = 0; n < count; n++) {
      x += zigzag(commands[i++]);
      y += zigzag(commands[i++]);
      if (command === MOVE_TO) parts.push([[x, y]]);
      else if (parts.length === 0) throw malformed("a line without a start");
      else parts.at(-1)!.push([x, y]);
    }
  }
  return type === "polygon" ? parts.filter((ring) => ring.length >= 4) : parts;
}

function readLayer(block: Uint8Array): TileLayer {
  let name = "";
  let extent = 4096;
  const keys: string[] = [];
  const values: Array<string | number | boolean> = [];
  const blocks: Uint8Array[] = [];
  const reader = new Reader(block);
  reader.fields((field) => {
    if (field === 1) name = reader.text();
    else if (field === 2) blocks.push(reader.block());
    else if (field === 3) keys.push(reader.text());
    else if (field === 4) values.push(readValue(reader.block()));
    else if (field === 5) extent = reader.varint();
    else return false;
    return true;
  });
  // Keys and values may follow the features that point at them.
  const features = blocks.flatMap((each): TileFeature[] => {
    let type: TileFeature["type"] | undefined;
    let pairs: number[] = [];
    let commands: number[] = [];
    const feature = new Reader(each);
    feature.fields((field) => {
      if (field === 2) pairs = varints(feature.block());
      else if (field === 3)
        type = TYPES[feature.varint() as keyof typeof TYPES];
      else if (field === 4) commands = varints(feature.block());
      else return false;
      return true;
    });
    if (!type) return [];
    const tags: TileFeature["tags"] = {};
    for (let i = 0; i + 1 < pairs.length; i += 2)
      if (pairs[i] < keys.length && pairs[i + 1] < values.length)
        tags[keys[pairs[i]]] = values[pairs[i + 1]];
    return [{ type, tags, parts: readGeometry(commands, type) }];
  });
  return { name, extent, features };
}

/** The layers named, in the order of the tile. */
export function readVectorTile(
  bytes: Uint8Array,
  layers: readonly string[],
): TileLayer[] {
  const out: TileLayer[] = [];
  const reader = new Reader(bytes);
  reader.fields((field) => {
    if (field !== 3) return false;
    const layer = readLayer(reader.block());
    if (layers.includes(layer.name)) out.push(layer);
    return true;
  });
  return out;
}
