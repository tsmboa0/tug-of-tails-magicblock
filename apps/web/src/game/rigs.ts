// The rig that draws each animal. They all share the gecko's skeleton, poses and face rig.
import type { Animal } from "@tug/shared";
import { Gecko } from "./gecko";
import { Dog } from "./dog";
import { Cat } from "./cat";
import { Frog } from "./frog";

export const RIGS: Record<Animal, typeof Gecko> = { gecko: Gecko, dog: Dog, cat: Cat, frog: Frog };
