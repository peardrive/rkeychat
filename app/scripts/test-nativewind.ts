// For the unit tests only (vite.config.ts, test.alias): NativeWind as far as PearKit's modules need it to load in Node.
// Its real runtime (react-native-css-interop) is CommonJS that requires React Native's own source and carries JSX in a
// .js file, neither of which Node can read. The tests draw nothing; they call PearKit's rules (askStatus, fileViewFrom,
// parseMarkdown…), so the class names only have to be there, not to mean anything.
export const vars = (v: Record<string, string>) => v;
