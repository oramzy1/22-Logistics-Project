import { useColorScheme as useColorSchemeCore } from 'react-native';

export const useColorScheme = () => {
  const coreScheme = useColorSchemeCore();
  // Newer RN can report 'unspecified' (not in its types); null means no preference.
  return coreScheme === 'dark' ? 'dark' : 'light';
};
