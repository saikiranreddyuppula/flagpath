import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';

dayjs.extend(relativeTime);

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export function formatDate(d) {
  if (!d) return '';
  return dayjs(d).format('YYYY-MM-DD HH:mm');
}

export function formatRelative(d) {
  if (!d) return '';
  return dayjs(d).fromNow();
}
