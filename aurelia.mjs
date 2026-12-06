// Compatibility bridge for previously cached clients. Retire after cache cutover.
export * from "./gracex.mjs";
export { GRACEX as AURELIA, learnGracexFeedback as learnAureliaFeedback } from "./gracex.mjs";
