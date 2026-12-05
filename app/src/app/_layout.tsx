import { Stack } from 'expo-router';
import { NuvioThemeProvider } from '../constants/nuvioTheme';

export default function RootLayout() {
  return (
    <NuvioThemeProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#0D0D0D' } }}>
        <Stack.Screen name="index" />
      </Stack>
    </NuvioThemeProvider>
  );
}
