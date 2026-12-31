// Since version 26, electron-builder names the program after productName alone. This puts the full
// description from package.json back, so Task Manager keeps showing "Nexapop by NexaSecure AI".
// It runs as "afterSign" because the builder writes its own text just before that. If Nexapop ever gets a
// signing certificate, this has to go: changing the program after signing breaks the signature.
const fs = require("node:fs");
const path = require("node:path");
const { NtExecutable, NtExecutableResource, Resource } = require("resedit");

exports.default = async function describeExe({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName !== "win32") return;
  const { productFilename, description } = packager.appInfo;
  const file = path.join(appOutDir, `${productFilename}.exe`);
  const exe = NtExecutable.from(fs.readFileSync(file));
  const resources = NtExecutableResource.from(exe);
  const [info] = Resource.VersionInfo.fromEntries(resources.entries);
  info.setStringValues(info.getAllLanguagesForStringValues()[0], { FileDescription: description });
  info.outputToResourceEntries(resources.entries);
  resources.outputResource(exe);
  fs.writeFileSync(file, Buffer.from(exe.generate()));
};
