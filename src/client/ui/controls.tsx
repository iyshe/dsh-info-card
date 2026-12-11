/** Shared form layout helpers: a label and a control in the plugin's field grid. */
import * as React from 'react';

export function field(label, control) {
  return [<label key={`l-${label}`}>{label}</label>, <span key={`c-${label}`}>{control}</span>];
}