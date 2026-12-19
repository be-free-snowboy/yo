import type { LocalDate, Target, Weekday } from '@yo/domain'
import { ko } from '../copy/ko'

/** "15회", "40초", "2분", "1분 30초". */
export function formatTarget(target: Target): string {
    if (target.type === 'reps') return `${target.reps}회`
    return formatSeconds(target.seconds)
}

export function formatSeconds(total: number): string {
    if (total < 60) return `${total}초`
    const m = Math.floor(total / 60)
    const s = total % 60
    return s === 0 ? `${m}분` : `${m}분 ${s}초`
}

/** "3세트 × 15회". */
export function formatDose(sets: number, target: Target): string {
    return `${sets}세트 × ${formatTarget(target)}`
}

/** Whole minutes for an estimate, at least 1. */
export function minutesOf(seconds: number): number {
    return Math.max(1, Math.round(seconds / 60))
}

/** "12월 18일 금요일". */
export function formatDate(date: LocalDate): string {
    return `${date.month()}월 ${date.dayOfMonth()}일 ${ko.weekdaysLong[date.weekday()]}`
}

/** "12월 18일". */
export function formatShortDate(date: LocalDate): string {
    return `${date.month()}월 ${date.dayOfMonth()}일`
}

export function weekdayShort(day: Weekday): string {
    return ko.weekdays[day]
}

/** "월·수·금". */
export function formatWeekdays(days: readonly Weekday[]): string {
    return days.map(weekdayShort).join('·')
}

/** 0.734 → "73%" (rings may pass 100 %). */
export function percent(ratio: number): string {
    return `${Math.round(Math.max(0, ratio) * 100)}%`
}

/** Epoch ms → "12월 18일" in the device's zone (display only). */
export function formatInstantDate(epochMs: number): string {
    const d = new Date(epochMs)
    return `${d.getMonth() + 1}월 ${d.getDate()}일`
}

/** "2:05" — a countdown readout. */
export function formatClock(ms: number): string {
    const total = Math.max(0, Math.ceil(ms / 1000))
    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
