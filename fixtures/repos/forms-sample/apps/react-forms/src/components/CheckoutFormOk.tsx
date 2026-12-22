import { Input } from '@chakra-ui/react';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { Field, Form, Formik } from 'formik';

// Correct pattern (1.3.5): each field component names its purpose with autoComplete, which the
// library passes on to the <input> it renders. A field that doesn't ask for the user's own data
// (a gift message) needs no token.
export function CheckoutFormOk() {
  return (
    <Formik initialValues={{ email: '', phone: '', postcode: '', fullName: '' }} onSubmit={() => {}}>
      <Form>
        <TextField label="Email address" name="email" type="email" autoComplete="email" />
        <TextField label="Phone number" name="phone" type="tel" autoComplete="tel" />
        <Input name="postcode" placeholder="Postcode" autoComplete="postal-code" />
        <Field name="fullName" placeholder="Full name" autoComplete="name" />
        <TextField
          label="Country"
          name="country"
          select
          defaultValue="GB"
          slotProps={{ htmlInput: { autoComplete: 'country' } }}
        >
          <MenuItem value="GB">United Kingdom</MenuItem>
          <MenuItem value="IE">Ireland</MenuItem>
        </TextField>
        <TextField label="Gift message" name="giftMessage" multiline />
        <button type="submit">Pay now</button>
      </Form>
    </Formik>
  );
}
