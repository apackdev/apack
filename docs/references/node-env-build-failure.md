# `NODE_ENV=production` in the shell breaks a build

While `NODE_ENV=production` is set, `npm install` and `npm ci` leave out every development dependency, and the compilers
are among them: `typescript`, `tsdown`, `tsup`, `vite`, Electron itself. The next `npm run dev`, or any build, then stops
at a program or a module that isn't there. The install says so in one line (`preinstall` in the root's `package.json`),
which is easy to miss.

## Repair

```bash
echo $NODE_ENV    # production
unset NODE_ENV
npm install
```

If it comes back in a new shell, look for `export NODE_ENV=production` in its profile (`~/.zshrc`, `~/.bashrc`).

## What keeps it out

- `build/build.sh` installs with `NODE_ENV=development`, since a production build compiles too. What only a build needs
  stays out of the app: electron-builder takes along what the manifests name as `dependencies`, and
  `electron-builder.mjs` leaves out more by name.
- `npm run session:new` asks for the development dependencies whatever the shell has.
- `npm run dev` sets the variable to `development` itself.
- A terminal in the app, and an agent it starts, get none of the variables the app sets for its own processes, and this
  is one of them (`APP_PROCESS_ENV_VARS`, `@apackdev/sdk/utils`).
