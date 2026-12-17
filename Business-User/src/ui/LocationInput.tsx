import React from "react";
import { View } from "react-native";
import { FormInput } from "./FormInput";
import { DropdownInput } from "./DropdownInput";
import { RIVERS_LGAS } from "../utils/nigeriaLocations";
import { useAppTheme } from "./useAppTheme";

interface LocationInputProps {
  label: string;
  placeholder?: string;
  leftIcon?: React.ReactNode;
  street: string;
  lga: string;
  options?: string[];
  /** LGAs switched off by the admin (name → reason): greyed out; tapping shows the reason. */
  unavailable?: Record<string, string>;
  onStreetChange: (val: string) => void;
  onLGASelect: (lga: string) => void;
}

export const LocationInput: React.FC<LocationInputProps> = ({
  label,
  placeholder = "Enter street / area name",
  leftIcon,
  street,
  lga,
  options = RIVERS_LGAS,
  unavailable = {},
  onStreetChange,
  onLGASelect,
}) => (
  <View>
    <FormInput
      label={label}
      placeholder={placeholder}
      value={street}
      onChangeText={onStreetChange}
      leftIcon={leftIcon}
    />
    {/* Sits visually below the address input - no label so it reads as part of the same field */}
    <DropdownInput
      placeholder="Select LGA (Rivers State)"
      options={options.map((o) =>
        unavailable[o]
          ? {
              label: o,
              value: o,
              disabled: true,
              disabledNote: "Not available yet",
              disabledTitle: `${o} is not available yet`,
              disabledReason: unavailable[o],
            }
          : { label: o, value: o },
      )}
      value={lga}
      onSelect={onLGASelect}
    />
  </View>
);
