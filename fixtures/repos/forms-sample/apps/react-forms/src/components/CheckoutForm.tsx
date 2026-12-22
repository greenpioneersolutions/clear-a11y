import { Input } from '@chakra-ui/react';
import TextField from '@mui/material/TextField';
import { Field, Form, Formik } from 'formik';

// Barriers (1.3.5): library field components that ask for the user's own data with no
// autoComplete token, and one whose token names another purpose than its label (F107).
export function CheckoutForm() {
  return (
    <Formik initialValues={{ email: '', phone: '', postcode: '', fullName: '' }} onSubmit={() => {}}>
      <Form>
        {/* MUI: the label asks for the email address, and nothing names the purpose. */}
        <TextField label="Email address" name="email" type="email" />

        {/* The token says email address, but the label asks for a phone number. */}
        <TextField label="Phone number" name="phone" autoComplete="email" />

        {/* Chakra: the placeholder asks for the postcode, and nothing names the purpose. */}
        <Input name="postcode" placeholder="Postcode" />

        {/* Formik renders an <input> of its own, with no autocomplete token. */}
        <Field name="fullName" placeholder="Full name" />

        <button type="submit">Pay now</button>
      </Form>
    </Formik>
  );
}
