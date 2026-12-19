-- Battery report (Field pack example): sends the first battery's voltage
-- to the ground station every 30 seconds. ArduPilot Lua scripting
-- (SCR_ENABLE = 1). Installed only when the pilot presses Install on the
-- plugin's page, with every drone disarmed.
local function update()
  local volts = battery:voltage(0)
  if volts then
    gcs:send_text(6, string.format("Battery %.1f V", volts))
  end
  return update, 30000
end

return update()
