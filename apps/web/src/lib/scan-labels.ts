/** What each kind of scan event is called in the back office. */
export const SCAN_LABELS: Record<string, string> = {
  label_bound: 'Label put on',
  created: 'Added',
  scanned_into_bin: 'Scanned into bin',
  bin_moved: 'Bin moved',
  moved_with_bin: 'Moved with its bin',
  item_moved: 'Moved',
  status_changed: 'Status changed',
  picked_up: 'Picked up',
  handed_over: 'Handed over',
};
