# Spindle

Mimir makes disks for [Spindle](https://linusakesson.net/software/spindle/) 3.1 by Linus Åkesson. The code Spindle puts on a disk (the boot
program, the loader and the drive's code) is in `packages/core/src/spindle/tables.ts`, and the rest of that folder
does what its tool `spin` does. Nothing of Spindle's is run from here: the folder has its licence, which goes along with
Mimir's installer.
