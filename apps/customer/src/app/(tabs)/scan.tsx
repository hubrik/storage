// The Scan tab has no page of its own: the tab bar opens Scan a label over the tabs. This is for whoever
// gets here by its address.
import { Redirect } from 'expo-router';

export default function ScanTab() {
  return <Redirect href="/places/scan" />;
}
