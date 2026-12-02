// One client for the whole server. IONBLINK_SECRET_KEY lives in .env.local, never with a NEXT_PUBLIC_ prefix.
import { IonBlink } from 'ionblink-node'

export const ib = new IonBlink(process.env.IONBLINK_SECRET_KEY!, { debug: process.env.NODE_ENV !== 'production' })
