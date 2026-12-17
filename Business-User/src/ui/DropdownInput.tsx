import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Pressable,
  TextInput,
  Alert,
} from "react-native";
import { ChevronDown } from "lucide-react-native";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  interpolate,
} from "react-native-reanimated";
import { useAppTheme } from "./useAppTheme";

interface DropdownInputProps {
  label?: string;
  placeholder?: string;
  options: any;
  value: any;
  onSelect: any;
}

const ITEM_HEIGHT = 50;
const SEARCH_HEIGHT = 49; // 45 + 4 margin
const LIST_PADDING = 8;
// Roughly 7 rows visible before scrolling.
const MAX_HEIGHT = 360;
// Short lists (trip type, durations of a few options) don't need a search box.
const SEARCH_MIN_OPTIONS = 7;

const formatEnumLabel = (str: string) => str.replace(/_/g, " ");

const getOptionLabel = (item: any): string => {
  if (item === null || item === undefined) return "";
  if (typeof item !== "object") {
    return typeof item === "string" ? formatEnumLabel(item) : String(item);
  }
  const base =
    item.label ??
    (typeof item.value === "string" ? formatEnumLabel(item.value) : "");
  return item.price !== undefined && item.price !== null
    ? `${base} (₦${item.price.toLocaleString()})`
    : base;
};

export const DropdownInput: React.FC<DropdownInputProps> = ({
  label,
  placeholder,
  options,
  value,
  onSelect,
}) => {
  // const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { colors: themeColors } = useAppTheme();
  const styles = createStyles(themeColors);

  const progress = useSharedValue(0);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (!next) setSearch("");
    progress.value = next
      ? withSpring(1, { damping: 15, stiffness: 120, mass: 0.5 })
      : withTiming(0, { duration: 200 });
  };

  const showSearch = options.length >= SEARCH_MIN_OPTIONS;
  const filteredOptions = options.filter((item: any) => {
    const label = getOptionLabel(item);
    return label.toLowerCase().includes(search.toLowerCase());
  });
  // Size the panel for everything it renders (search box, "Clear selection"
  // and the options), so short lists aren't cut down to the first row or two.
  const contentHeight =
    (showSearch ? SEARCH_HEIGHT : 0) +
    (value ? ITEM_HEIGHT : 0) +
    ITEM_HEIGHT * Math.max(filteredOptions.length, 1) +
    LIST_PADDING;
  const containerHeight = Math.min(contentHeight, MAX_HEIGHT);

  const dropdownStyle = useAnimatedStyle(() => {
    return {
      height: progress.value * containerHeight,
      opacity: progress.value,
      transform: [
        {
          translateY: interpolate(progress.value, [0, 1], [-10, 0]),
        },
      ],
    };
  });

  const chevronStyle = useAnimatedStyle(() => {
    return {
      transform: [
        {
          rotate: `${interpolate(progress.value, [0, 1], [0, 180])}deg`,
        },
      ],
    };
  });

  return (
    <View style={styles.wrapper}>
      {label && <Text style={styles.label}>{label}</Text>}

      <TouchableOpacity
        style={styles.input}
        activeOpacity={0.8}
        onPress={toggle}
      >
        <Text style={[styles.value, !value && styles.placeholder]}>
          {value ? getOptionLabel(value) : placeholder}
        </Text>

        <Animated.View style={chevronStyle}>
          <ChevronDown size={18} color="#9CA3AF" />
        </Animated.View>
      </TouchableOpacity>

      {/* Overlay + Dropdown */}
      {open && (
        <>
          <Pressable
            style={[StyleSheet.absoluteFill, styles.dropdownBody]}
            onPress={toggle}
          />

          <Animated.ScrollView
            style={[styles.dropdown, dropdownStyle, styles.dropdownBody]}
            showsVerticalScrollIndicator={true}
            nestedScrollEnabled={true}
            contentContainerStyle={{ paddingVertical: 4 }}
          >
            {showSearch && (
              <TextInput
                placeholder="Search..."
                placeholderTextColor={themeColors.textSecondary}
                value={search}
                onChangeText={setSearch}
                style={styles.searchInput}
              />
            )}
            {value && (
              <TouchableOpacity
                style={styles.clearOption}
                onPress={() => {
                  onSelect(null);
                  setSearch("");
                  toggle();
                }}
              >
                <Text style={styles.clearText}>Clear selection</Text>
              </TouchableOpacity>
            )}
            {filteredOptions.map((item: any, index: any) => {
              const isDisabled = typeof item === "object" && item !== null && !!item.disabled;
              const isSelected =
                typeof item === "object" && item !== null && "value" in item
                  ? value === item.value
                  : value === item;

              return (
                <TouchableOpacity
                  key={index}
                  style={[styles.option, isSelected && styles.selectedOption, isDisabled && styles.disabledOption]}
                  accessibilityState={{ disabled: isDisabled, selected: isSelected }}
                  onPress={() => {
                    // Greyed-out options explain themselves instead of doing nothing.
                    if (isDisabled) {
                      Alert.alert(
                        item.disabledTitle ?? "Not available yet",
                        item.disabledReason ?? `${getOptionLabel(item)} is not available at the moment.`,
                      );
                      return;
                    }
                    const resolved =
                      typeof item === "object" &&
                      item !== null &&
                      "value" in item
                        ? item.value
                        : item;
                    onSelect(resolved);
                    toggle();
                  }}
                >
                  <Text
                    style={[
                      styles.optionText,
                      isSelected && styles.selectedText,
                      isDisabled && styles.disabledText,
                    ]}
                  >
                    {getOptionLabel(item)}
                  </Text>
                  {isDisabled && item.disabledNote ? (
                    <Text style={styles.disabledNote}>{item.disabledNote}</Text>
                  ) : null}
                </TouchableOpacity>
              );
            })}
            {filteredOptions.length === 0 && (
              <View style={styles.option}>
                <Text style={styles.placeholder}>No matches</Text>
              </View>
            )}
          </Animated.ScrollView>
        </>
      )}
    </View>
  );
};

const createStyles = (themeColors: any) =>
  StyleSheet.create({
    wrapper: {
      marginBottom: 20,
    },
    dropdownBody: {
      zIndex: 1000,
    },
    label: {
      fontSize: 14,
      fontWeight: "500",
      marginBottom: 8,
      color: themeColors.textSecondary,
    },
    input: {
      height: 52,
      borderWidth: 1,
      borderColor: themeColors.border,
      borderRadius: 12,
      paddingHorizontal: 16,
      backgroundColor: themeColors.background,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    value: {
      fontSize: 14,
      color: themeColors.text,
    },
    placeholder: {
      color: themeColors.textSecondary,
    },
    dropdown: {
      marginTop: 6,
      backgroundColor: themeColors.background,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: themeColors.border,
      overflow: "hidden",
      elevation: 6,
    },
    searchInput: {
      height: 45,
      borderBottomWidth: 1,
      borderColor: themeColors.border,
      paddingHorizontal: 12,
      marginBottom: 4,
      color: themeColors.text,
    },
    option: {
      height: ITEM_HEIGHT,
      justifyContent: "center",
      paddingHorizontal: 16,
    },
    selectedOption: {
      backgroundColor: themeColors.card,
    },
    optionText: {
      fontSize: 14,
      color: themeColors.text,
    },
    disabledOption: {
      opacity: 0.5,
    },
    disabledText: {
      color: themeColors.textSecondary,
    },
    disabledNote: {
      fontSize: 11,
      color: themeColors.textSecondary,
      marginTop: 1,
    },
    selectedText: {
      fontWeight: "600",
    },
    clearOption: {
      height: ITEM_HEIGHT,
      justifyContent: "center",
      paddingHorizontal: 16,
      borderBottomWidth: 1,
      borderColor: themeColors.border,
    },

    clearText: {
      fontSize: 14,
      color: "red", // or themeColors.error if you have one
      fontWeight: "500",
    },
  });
