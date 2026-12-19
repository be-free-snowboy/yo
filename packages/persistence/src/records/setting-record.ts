import { D, type Infer } from '../codec/decoder'

export const SETTING_DATA = D.object({ key: D.string(), value: D.string() })

/** One application setting. */
export type SettingData = Infer<typeof SETTING_DATA>
