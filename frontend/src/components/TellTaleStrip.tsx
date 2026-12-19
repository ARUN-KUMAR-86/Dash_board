import React from 'react'
import {
  AlertTriangle,
  BatteryCharging,
  BatteryWarning,
  CircleAlert,
  DoorOpen,
  Fuel,
  Gauge,
  Lamp,
  Radio,
  ShieldAlert,
  Thermometer,
  Zap,
} from 'lucide-react'
import { DecodedSignals } from '../types/telemetry'

interface Props {
  signals: DecodedSignals
  hasTimeout: boolean
  lampCheck?: boolean
  lampWaveIndex?: number
}

export const TellTaleStrip: React.FC<Props> = ({
  signals,
  hasTimeout,
  lampCheck = false,
  lampWaveIndex = -1,
}) => {
  const checkLit = (idx: number) => lampCheck && lampWaveIndex >= idx

  return (
    <div className={`telltale-strip ${lampCheck ? 'lamp-check' : ''}`}>
      <div className="telltale-group">
        <span className={`tell-lamp ${checkLit(0) || signals.headlight_on ? 'on-green' : ''}`} title="Headlights ON">
          <Lamp size={17} />
          <span>LOW</span>
        </span>
        <span className={`tell-lamp ${checkLit(1) || signals.high_beam ? 'on-blue' : ''}`} title="High Beam">
          <Zap size={17} />
          <span>HI</span>
        </span>
        <span className={`tell-lamp ${checkLit(2) || signals.parking_brake ? 'on-red' : ''}`} title="Parking Brake">
          <CircleAlert size={17} />
          <span>P</span>
        </span>
        <span
          className={`tell-lamp ${checkLit(3) || signals.brake_active || signals.brake_warning ? 'on-red' : ''}`}
          title="Brake Indicator"
        >
          <CircleAlert size={17} />
          <span>BRK</span>
        </span>
        <span className={`tell-lamp ${checkLit(4) || signals.abs_active ? 'on-amber' : ''}`} title="ABS Active">
          <Gauge size={16} />
          <span>ABS</span>
        </span>
      </div>

      <div className="telltale-group">
        <span
          className={`tell-lamp ${checkLit(5) || (signals.hazard_lights && signals.blinker_phase) ? 'on-amber' : ''}`}
          title="Hazard Lights"
        >
          <AlertTriangle size={18} />
          <span>HZD</span>
        </span>
        <span
          className={`tell-lamp ${checkLit(6) || signals.mil_warning ? 'on-amber' : ''}`}
          title="Check Engine / MIL"
        >
          <AlertTriangle size={17} />
          <span>MIL</span>
        </span>
        <span
          className={`tell-lamp ${checkLit(7) ? 'on-red' : signals.coolant_warning || signals.overheat_warning ? 'blink-red' : ''}`}
          title="Coolant Temperature Warning"
        >
          <Thermometer size={17} />
          <span>TMP</span>
        </span>
        <span
          className={`tell-lamp ${checkLit(8) ? 'on-green' : signals.low_voltage_warning ? 'on-red' : signals.charging_active ? 'on-green' : ''}`}
          title="Battery / Charging"
        >
          {signals.low_voltage_warning ? <BatteryWarning size={17} /> : <BatteryCharging size={17} />}
          <span>BAT</span>
        </span>
        <span
          className={`tell-lamp ${checkLit(9) || signals.low_fuel_warning ? 'on-amber' : ''}`}
          title="Low Fuel Warning"
        >
          <Fuel size={17} />
          <span>FUEL</span>
        </span>
        <span
          className={`tell-lamp ${checkLit(10) ? 'on-red' : signals.seatbelt_warning ? 'blink-red' : ''}`}
          title="Seatbelt Warning"
        >
          <ShieldAlert size={17} />
          <span>BELT</span>
        </span>
        <span
          className={`tell-lamp ${checkLit(11) || signals.any_door_open ? 'on-amber' : ''}`}
          title="Door Open Warning"
        >
          <DoorOpen size={17} />
          <span>DOOR</span>
        </span>
        <span
          className={`tell-lamp ${checkLit(12) ? 'on-amber' : hasTimeout ? 'blink-red' : ''}`}
          title="CAN Communication Timeout"
        >
          <Radio size={17} />
          <span>CAN</span>
        </span>
      </div>
    </div>
  )
}
