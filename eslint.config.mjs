import next from "eslint-config-next";

const config = [{ ignores: [".next/**", "drizzle/**", "node_modules/**"] }, ...next];
export default config;
