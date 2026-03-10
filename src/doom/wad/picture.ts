import type { Color, TypedArray } from "three";
import { dword, int16, word } from "./wadfile";

export type Palette = Color[];

const colourBuffer = (col: Color, buff: TypedArray, offset: number) => {
    buff[offset + 0] = col.r * 255;
    buff[offset + 1] = col.g * 255;
    buff[offset + 2] = col.b * 255;
    buff[offset + 3] = 255;
}

export interface Picture {
    readonly xOffset: number;
    readonly yOffset: number;
    readonly width: number;
    readonly height: number;

    toBuffer(buffer: TypedArray): void;
    toAtlasBuffer(buffer: TypedArray, width: number, x: number, y: number): void;
}

export class FixedSizePicture implements Picture {
    readonly xOffset = 0;
    readonly yOffset = 0;

    constructor(
        private lump: Uint8Array, readonly palette: Palette,
        readonly width: number, readonly height: number,
    ) {}

    toBuffer(buffer: TypedArray) {
        const size = this.width * this.height;
        for (let i = 0; i < size; i++) {
            colourBuffer(this.palette[this.lump[i]], buffer, i * 4);
        }
    }

    toAtlasBuffer(buffer: TypedArray, width: number, ax: number, ay: number) {
        for (let x = 0; x < this.width; x++) {
            for (let y = 0; y < this.height; y++) {
                const col = this.palette[this.lump[y * this.width + x]];
                // NB: we y-flip flat textures for the texture atlas (NOT wall textures though)
                const n = (ay + (this.height - y - 1)) * width + x + ax;
                colourBuffer(col, buffer, n * 4);
            }
        }
    }
}

export class LumpPicture implements Picture {
    readonly xOffset: number;
    readonly yOffset: number;
    readonly width: number;
    readonly height: number;

    constructor(private lump: Uint8Array, readonly palette: Palette) {
        this.width = word(this.lump, 0);
        this.height = word(this.lump, 2);
        this.xOffset = int16(word(this.lump, 4));
        this.yOffset = int16(word(this.lump, 6));
        if (this.lump.length !== 4096 && (this.width > 2048 || this.height > 2048)) {
            console.warn('bad pic?', lump, this.width, this.height)
        }
    }

    toAtlasBuffer(buffer: TypedArray, width: number, ax: number, ay: number) {
        this.pixels((col, x, y) => {
            let i = 4 * ((ay + y) * width + x + ax);
            colourBuffer(col, buffer, i);
        });
    }

    toBuffer(buffer: TypedArray): void {
        this.pixels((col, x, y) => {
            let i = 4 * (y * this.width + x);
            colourBuffer(col, buffer, i);
        });
    }

    pixels(fn: (col: Color, x: number, y: number) => void) {
        // Based on the "Converting from a doom picture" of https://doomwiki.org/wiki/Picture_format
        for (let x = 0; x < this.width; x++) {
            let seek = dword(this.lump, 8 + x * 4);

            let topOffset = 0;
            for (let rowStart = this.lump[seek]; rowStart !== undefined && rowStart !== 255; rowStart = this.lump[seek]) {
                // tall patch support https://doomwiki.org/wiki/Picture_format#Tall_patches
                topOffset = (rowStart <= topOffset) ? topOffset + rowStart : rowStart;

                let pixelCount = this.lump[seek + 1];
                seek += 3; // 2 + 1 dummy byte
                for (let y = 0; y < pixelCount; y++) {
                    fn(this.palette[this.lump[seek]], x, y + topOffset);
                    seek += 1;
                }
                seek += 1; // dummy byte
            }
        }
    }
}

interface Patch {
    pic: LumpPicture;
    originX: number;
    originY: number;
}
export class PatchPicture implements Picture {
    readonly xOffset = 0;
    readonly yOffset = 0;

    constructor(
        readonly width: number,
        readonly height: number,
        private patches: Patch[]) {}

    toAtlasBuffer(buff: TypedArray, awidth: number, ax: number, ay: number) {
        for (const patch of this.patches) {
            const originX = patch.originX;
            const originY = Math.max(0, patch.originY);
            patch.pic.pixels((col, x, y) => {
                const tx = originX + x;
                const ty = originY + y;
                if (tx < 0 || tx >= this.width || ty < 0 || ty >= this.height) {
                    return;
                }
                const idx = 4 * ((ty + ay) * awidth + tx + ax);
                colourBuffer(col, buff, idx);
            })
        }
    }

    toBuffer(buff: TypedArray): void {
        for (const patch of this.patches) {
            const originX = patch.originX;
            const originY = Math.max(0, patch.originY);
            patch.pic.pixels((col, x, y) => {
                const tx = originX + x;
                const ty = originY + y;
                if (tx < 0 || tx >= this.width || ty < 0 || ty >= this.height) {
                    return;
                }
                const idx = 4 * (ty * this.width + tx);
                colourBuffer(col, buff, idx);
            });
        }
    }
}