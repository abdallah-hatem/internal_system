/** next.config.ts: a font imported this way is its address. */
declare module '*.woff2?url' {
  const url: string;
  export default url;
}
