// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
import { startRegistration, startAuthentication, browserSupportsWebAuthn } from '@simplewebauthn/browser'
import { api } from './api'

export const passkeySupported = () => browserSupportsWebAuthn()

export async function registerPasskey(deviceName = 'Klucz dostępu'): Promise<void> {
  const options = await api.waRegOptions()
  const credential = await startRegistration({ optionsJSON: options })
  await api.waRegVerify(credential, deviceName)
}
export async function loginWithPasskey(): Promise<any> {
  const options = await api.waLoginOptions()
  const credential = await startAuthentication({ optionsJSON: options })
  return api.waLoginVerify(credential)
}
