// Pictures that are imported: TypeScript does not know them by itself.
declare module '*.png' {
  import type { ImageSourcePropType } from 'react-native';
  const picture: ImageSourcePropType;
  export default picture;
}
