// Programmatic entry point.
export { exportDocx, resolveInput, defaultOptions } from "./pipeline.mjs";
export { loadProfile, listBundledProfiles } from "./profile/loader.mjs";
export { transformAst, createReport } from "./ast/transform.mjs";
export { flattenInlineMath } from "./ast/math/flatten.mjs";
export { ceToTex, ceToTextTokens } from "./ast/math/mhchem.mjs";
export { OpcPackage } from "./docx/package.mjs";
export { postProcess } from "./docx/postprocess.mjs";
export { buildReferenceDocx } from "./docx/reference.mjs";
export { distillProfile } from "./docx/distill.mjs";
export { auditPackage } from "./audit.mjs";
export { formatReport } from "./report.mjs";
export { parseYaml, stringifyYaml } from "./profile/yaml.mjs";
